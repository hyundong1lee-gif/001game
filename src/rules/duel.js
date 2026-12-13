// 결투 규칙: three.js 의존 없는 순수 로직. 좌표는 (x, z) 평면.
// 방향 'up' | 'left' | 'right' 은 항상 플레이어 화면 기준이다.

export const CFG = {
  arenaRadius: 9,
  playerSpeed: 4,
  playerRadius: 0.45,
  bossRadius: 0.7,
  bossSpeed: 2.8, // 접근 속도
  bossLunge: 3.5, // 베기 준비 중 따라붙는 속도 (도망쳐서 피하기 방지)
  bossKeep: 3.2, // 보스가 유지하는 거리
  bossReach: 4.6, // 베기가 닿는 거리
  maxHp: 3,
  invuln: 0.5, // 피격 후 무적(초). 콤보 간격(0.8초)보다 짧게
  guardBefore: 0.22, // 타격 전 이 시간 안에 누르면 패링
  guardAfter: 0.06, // 타격 후 이 시간까지 허용
  guardCooldown: 0.5, // 방어 연타 방지
  aimGrace: 0.15, // 스틱을 놓은 직후에도 방향 인정
  parryPosture: 20, // 패링 1회당 자세 증가
  hitPostureLoss: 10, // 맞으면 자세 감소
  decayDelay: 3, // 마지막 패링 후 이 시간이 지나면 자세 감소 시작
  decayRate: 5, // 초당 감소량
  breakTime: 5, // 자세 붕괴 지속
  recoverPosture: 40, // 붕괴 후 회복 시 자세
  strikeReach: 4.2,
  slashRecover: 0.3, // 타격 후 다음 동작까지
  patternRest: 1.0,
  startRest: 1.5,
};

const s = (dir, windup) => ({ dir, windup });
// 순서 고정 패턴: 여러 번 죽으며 외우는 구조
export const PATTERNS = [
  [s('up', 0.9)],
  [s('left', 0.9), s('right', 0.55)],
  [s('right', 0.9), s('right', 0.55), s('up', 0.6)],
  [s('up', 0.9), s('left', 0.5), s('right', 0.5), s('up', 0.7)],
  [s('left', 0.9), s('up', 0.6)],
];

export function createDuel() {
  return {
    time: 0,
    phase: 'fight', // fight | dead | won
    player: {
      x: 0, z: 6, hp: CFG.maxHp, invuln: 0,
      aim: null, lastAim: null, lastAimAt: -99,
      guardAt: -99, guardDir: null, guardReadyAt: 0,
    },
    boss: {
      x: 0, z: -3, mode: 'rest', // rest | slash | broken
      timer: CFG.startRest, patIdx: 0, slashIdx: 0, slash: null,
      posture: 0, lastParryAt: -99, brokenLeft: 0,
    },
  };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// input: { move:{x,y}, aim, guardPressed, strikePressed }  move.y>0 = 보스 쪽, move.x>0 = 화면 오른쪽
export function stepDuel(st, input, dt) {
  const ev = [];
  if (st.phase !== 'fight') return ev;
  st.time += dt;
  const p = st.player;
  const b = st.boss;
  p.invuln = Math.max(0, p.invuln - dt);

  // 이동 (보스를 바라보는 카메라 기준)
  const d0 = dist(p, b) || 1;
  const fx = (b.x - p.x) / d0;
  const fz = (b.z - p.z) / d0;
  const mv = input.move ?? { x: 0, y: 0 };
  const m = Math.min(1, Math.hypot(mv.x, mv.y));
  const mm = Math.hypot(mv.x, mv.y) || 1;
  const mx = (mv.x / mm) * m;
  const my = (mv.y / mm) * m;
  p.x += (fx * my - fz * mx) * CFG.playerSpeed * dt;
  p.z += (fz * my + fx * mx) * CFG.playerSpeed * dt;
  const pr = Math.hypot(p.x, p.z);
  if (pr > CFG.arenaRadius) { p.x *= CFG.arenaRadius / pr; p.z *= CFG.arenaRadius / pr; }
  const gap = CFG.playerRadius + CFG.bossRadius;
  const d1 = dist(p, b);
  if (d1 < gap && d1 > 0) { p.x = b.x + ((p.x - b.x) / d1) * gap; p.z = b.z + ((p.z - b.z) / d1) * gap; }

  // 조준 + 방어
  p.aim = input.aim ?? null;
  if (p.aim) { p.lastAim = p.aim; p.lastAimAt = st.time; }
  if (input.guardPressed && st.time >= p.guardReadyAt) {
    p.guardAt = st.time;
    p.guardDir = p.aim ?? (st.time - p.lastAimAt <= CFG.aimGrace ? p.lastAim : null);
    p.guardReadyAt = st.time + CFG.guardCooldown;
    ev.push({ type: 'guard', dir: p.guardDir });
  }

  // 일격
  if (input.strikePressed && b.mode === 'broken' && dist(p, b) <= CFG.strikeReach) {
    st.phase = 'won';
    ev.push({ type: 'win' });
    return ev;
  }

  updateBoss(st, dt, ev);
  return ev;
}

function approach(st, speed, dt) {
  const { player: p, boss: b } = st;
  const d = dist(p, b);
  if (d > CFG.bossKeep) {
    const k = Math.min(speed * dt, d - CFG.bossKeep) / d;
    b.x += (p.x - b.x) * k;
    b.z += (p.z - b.z) * k;
  }
}

function startSlash(st, ev) {
  const b = st.boss;
  const sl = PATTERNS[b.patIdx % PATTERNS.length][b.slashIdx];
  b.mode = 'slash';
  b.slash = { dir: sl.dir, windup: sl.windup, t: 0, startAt: st.time, impacted: false, resolved: false };
  ev.push({ type: 'windup', dir: sl.dir, windup: sl.windup });
}

function updateBoss(st, dt, ev) {
  const b = st.boss;
  const p = st.player;

  if (b.mode !== 'broken' && st.time - b.lastParryAt > CFG.decayDelay) {
    b.posture = Math.max(0, b.posture - CFG.decayRate * dt);
  }

  if (b.mode === 'rest') {
    approach(st, CFG.bossSpeed, dt);
    b.timer -= dt;
    if (b.timer <= 0 && dist(p, b) <= CFG.bossKeep + 0.3) {
      b.slashIdx = 0;
      startSlash(st, ev);
    }
  } else if (b.mode === 'slash') {
    const sl = b.slash;
    sl.t += dt;
    if (sl.t < sl.windup) approach(st, CFG.bossLunge, dt);
    if (!sl.impacted && sl.t >= sl.windup) {
      sl.impacted = true;
      ev.push({ type: 'impact', dir: sl.dir });
    }
    if (!sl.resolved && sl.t >= sl.windup + CFG.guardAfter) resolveSlash(st, ev);
    if (st.phase !== 'fight' || b.mode !== 'slash') return;
    if (sl.resolved && sl.t >= sl.windup + CFG.slashRecover) {
      b.slashIdx += 1;
      if (b.slashIdx < PATTERNS[b.patIdx % PATTERNS.length].length) {
        startSlash(st, ev);
      } else {
        b.mode = 'rest';
        b.timer = CFG.patternRest;
        b.slash = null;
        b.patIdx += 1;
      }
    }
  } else if (b.mode === 'broken') {
    b.brokenLeft -= dt;
    if (b.brokenLeft <= 0) {
      b.mode = 'rest';
      b.timer = CFG.startRest;
      b.posture = CFG.recoverPosture;
      ev.push({ type: 'recover' });
    }
  }
}

function resolveSlash(st, ev) {
  const { player: p, boss: b } = st;
  const sl = b.slash;
  sl.resolved = true;

  if (dist(p, b) > CFG.bossReach) {
    ev.push({ type: 'miss' });
    return;
  }

  const delta = p.guardAt - (sl.startAt + sl.windup); // 음수 = 타격보다 먼저 누름
  const inWindow = delta >= -CFG.guardBefore && delta <= CFG.guardAfter;

  if (inWindow && p.guardDir === sl.dir) {
    b.posture = Math.min(100, b.posture + CFG.parryPosture);
    b.lastParryAt = st.time;
    ev.push({ type: 'parry', dir: sl.dir, posture: b.posture, delta });
    if (b.posture >= 100) {
      b.mode = 'broken';
      b.brokenLeft = CFG.breakTime;
      b.slash = null;
      b.patIdx += 1;
      ev.push({ type: 'break' });
    }
    return;
  }

  if (inWindow) ev.push({ type: 'wrongdir', dir: sl.dir, guard: p.guardDir });
  if (p.invuln > 0) {
    ev.push({ type: 'hit', absorbed: true });
    return;
  }
  p.hp -= 1;
  p.invuln = CFG.invuln;
  b.posture = Math.max(0, b.posture - CFG.hitPostureLoss);
  ev.push({ type: 'hit', hp: p.hp });
  if (p.hp <= 0) {
    st.phase = 'dead';
    ev.push({ type: 'dead' });
  }
}
