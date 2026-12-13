// 결투 규칙: three.js 의존 없는 순수 로직. 좌표는 (x, z) 평면.
// 방향 'up' | 'left' | 'right' 은 항상 플레이어 화면 기준이다.

export const CFG = {
  arenaRadius: 11, // 넓힘: 벽에 몰려 뒤로 못 피하는 일을 줄인다
  playerSpeed: 4.4,
  evadeBoost: 1.7, // 막을 수 없는 공격(危) 준비 중에는 이동이 빨라진다
  attackMoveSlow: 0.5, // 공격 동작 중 이동 배율
  playerRadius: 0.45,
  bossRadius: 0.7,
  bossSpeed: 2.8, // 접근 속도
  bossLunge: 3.5, // 일반 베기 준비 중 따라붙는 속도 (도망쳐서 피하기 방지)
  bossKeep: 3.2, // 보스가 유지하는 거리
  bossReach: 4.6, // 일반 베기가 닿는 거리
  maxHp: 3,
  invuln: 0.6, // 피격 후 무적(초)
  knockback: 0.9,
  guardBefore: 0.25, // 타격 전 이 시간 안에 누르면 패링
  guardAfter: 0.08, // 타격 후 이 시간까지 허용
  perfectBefore: 0.09, // 완벽 패링 구간
  perfectAfter: 0.05,
  guardCooldown: 0.45, // 방어 연타 방지
  aimGrace: 0.15,
  parryPosture: 15,
  perfectPosture: 25,
  hitPostureLoss: 10,
  decayDelay: 3, // 마지막 자세 증가 후 이 시간이 지나면 감소 시작
  decayRate: 5,
  breakTime: 5, // 자세 붕괴 지속
  recoverPosture: 40,
  staggerTime: 0.8, // 완벽 패링 후 보스 경직 (반격 기회)
  attackReach: 4.8,
  attackTime: 0.32, // 공격 동작 전체 (이 동안 방어 불가)
  attackHitAt: 0.14, // 공격 판정 시점
  attackPosture: 9,
  openingPosture: 18, // 경직 중 공격
  greedLimit: 4, // 쉬는 보스를 연속으로 이만큼 때리면 튕겨내고 반격
  sweepReach: 4.1, // 하단 휘두르기: 이 거리 밖으로 물러나면 회피
  thrustReach: 7, // 찌르기: 고정된 직선 위에 있으면 맞음
  thrustWidth: 0.8,
  thrustLock: 0.55, // 방향 고정 후 피할 시간 // 찌르기 방향이 고정되는 시점(타격 전)
  thrustDash: 1.6,
  slashRecover: 0.3,
  dangerRecover: 0.55,
  patternRest: 1.9, // 패턴 사이 쉬는 시간 = 공격 기회
  dodgeOpening: 2.2, // 회피 성공 후 보스 경직
  lastParryOpening: 0.8, // 콤보 마지막 패링 후 틈
  startRest: 1.5,
  riseTime: 2.4, // 1차 일격 후 다시 일어서는 시간
  bossLives: 2,
  phase2Speed: 0.85, // 2막 준비 시간 배율
};

const S = (dir, windup) => ({ kind: 'slash', dir, windup });
const SWEEP = (windup) => ({ kind: 'sweep', dir: null, windup }); // 막기 불가 → 뒤로 피하기
const THRUST = (windup) => ({ kind: 'thrust', dir: null, windup }); // 막기 불가 → 옆으로 피하기
const COUNTER = { kind: 'slash', dir: 'up', windup: 0.5, counter: true };

// 순서 고정 패턴: 여러 번 죽으며 외우는 구조
export const PATTERNS = [
  [S('up', 0.9)],
  [S('left', 0.9), S('right', 0.6)],
  [SWEEP(1.3)],
  [S('right', 0.9), S('right', 0.6), S('up', 0.7)],
  [S('up', 0.9), THRUST(1.3)],
  [S('left', 0.9), S('up', 0.6), S('right', 0.6), SWEEP(1.2)],
];
export const PATTERNS2 = [
  [THRUST(1.3), S('left', 0.9), S('right', 0.6)],
  [S('up', 0.9), S('up', 0.6), SWEEP(1.2)],
  [S('right', 0.9), S('left', 0.6), S('up', 0.6), THRUST(1.2)],
  [SWEEP(1.2), S('up', 0.8), S('left', 0.6), S('right', 0.6)],
];

export function createDuel() {
  return {
    time: 0,
    phase: 'fight', // fight | dead | won
    player: {
      x: 0, z: 6, hp: CFG.maxHp, invuln: 0,
      aim: null, lastAim: null, lastAimAt: -99,
      guardAt: -99, guardDir: null, guardReadyAt: 0,
      attackT: -1, attackDone: false,
      streak: 0, bestStreak: 0,
    },
    boss: {
      x: 0, z: -3, mode: 'rest', // rest | slash | stagger | broken | rise
      timer: CFG.startRest, patIdx: 0, slashIdx: 0, slash: null,
      posture: 0, lastGainAt: -99, brokenLeft: 0,
      lives: CFG.bossLives, stage: 1, greed: 0,
    },
  };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const patterns = (b) => (b.stage === 2 ? PATTERNS2 : PATTERNS);

function clampArena(o) {
  const r = Math.hypot(o.x, o.z);
  if (r > CFG.arenaRadius) { o.x *= CFG.arenaRadius / r; o.z *= CFG.arenaRadius / r; }
}

// input: { move:{x,y}, aim, guardPressed, attackPressed }  move.y>0 = 보스 쪽, move.x>0 = 화면 오른쪽
export function stepDuel(st, input, dt) {
  const ev = [];
  if (st.phase !== 'fight') return ev;
  st.time += dt;
  const p = st.player;
  const b = st.boss;
  p.invuln = Math.max(0, p.invuln - dt);

  // 이동 (보스를 바라보는 카메라 기준). 공격 중에는 느려진다.
  const d0 = dist(p, b) || 1;
  const fx = (b.x - p.x) / d0;
  const fz = (b.z - p.z) / d0;
  const mv = input.move ?? { x: 0, y: 0 };
  const mm = Math.hypot(mv.x, mv.y);
  const k = mm > 1 ? 1 / mm : 1;
  const bs = b.mode === 'slash' ? b.slash : null;
  const evading = bs && bs.kind !== 'slash' && !bs.impacted;
  const speed = CFG.playerSpeed * (p.attackT >= 0 ? CFG.attackMoveSlow : 1) * (evading ? CFG.evadeBoost : 1);
  p.x += (fx * mv.y - fz * mv.x) * k * speed * dt;
  p.z += (fz * mv.y + fx * mv.x) * k * speed * dt;
  clampArena(p);
  const gap = CFG.playerRadius + CFG.bossRadius;
  const d1 = dist(p, b);
  if (d1 < gap && d1 > 0) { p.x = b.x + ((p.x - b.x) / d1) * gap; p.z = b.z + ((p.z - b.z) / d1) * gap; }

  // 조준 + 방어 (공격 중에는 방어 불가)
  p.aim = input.aim ?? null;
  if (p.aim) { p.lastAim = p.aim; p.lastAimAt = st.time; }
  if (input.guardPressed && p.attackT < 0 && st.time >= p.guardReadyAt) {
    p.guardAt = st.time;
    p.guardDir = p.aim ?? (st.time - p.lastAimAt <= CFG.aimGrace ? p.lastAim : null);
    p.guardReadyAt = st.time + CFG.guardCooldown;
    ev.push({ type: 'guard', dir: p.guardDir });
  }

  // 공격 / 일격
  if (input.attackPressed && p.attackT < 0) {
    if (b.mode === 'broken' && dist(p, b) <= CFG.attackReach) {
      deathblow(st, ev);
      if (st.phase !== 'fight') return ev;
    } else {
      p.attackT = 0;
      p.attackDone = false;
      ev.push({ type: 'attack' });
    }
  }
  if (p.attackT >= 0) {
    p.attackT += dt;
    if (!p.attackDone && p.attackT >= CFG.attackHitAt) { p.attackDone = true; attackHit(st, ev); }
    if (p.attackT >= CFG.attackTime) p.attackT = -1;
  }

  updateBoss(st, dt, ev);
  return ev;
}

function gainPosture(st, amount, ev) {
  const b = st.boss;
  b.posture = Math.min(100, b.posture + amount);
  b.lastGainAt = st.time;
  if (b.posture >= 100 && b.mode !== 'broken') {
    b.mode = 'broken';
    b.brokenLeft = CFG.breakTime;
    b.slash = null;
    b.patIdx += 1;
    ev.push({ type: 'break' });
  }
}

function attackHit(st, ev) {
  const { player: p, boss: b } = st;
  if (dist(p, b) > CFG.attackReach || b.mode === 'rise' || b.mode === 'broken') {
    ev.push({ type: 'whiff' });
    return;
  }
  if (b.mode === 'stagger') {
    ev.push({ type: 'attackhit', opening: true });
    gainPosture(st, CFG.openingPosture, ev);
    return;
  }
  if (b.mode === 'rest') {
    b.greed += 1;
    if (b.greed >= CFG.greedLimit) {
      b.greed = 0;
      ev.push({ type: 'deflect' });
      startSlash(st, ev, COUNTER);
      return;
    }
  }
  ev.push({ type: 'attackhit', opening: false });
  gainPosture(st, CFG.attackPosture, ev);
}

function deathblow(st, ev) {
  const b = st.boss;
  b.lives -= 1;
  ev.push({ type: 'deathblow', livesLeft: b.lives });
  if (b.lives <= 0) {
    st.phase = 'won';
    ev.push({ type: 'win' });
    return;
  }
  b.mode = 'rise';
  b.timer = CFG.riseTime;
  b.posture = 0;
  b.stage = 2;
  b.patIdx = 0;
  b.slash = null;
  ev.push({ type: 'phase2' });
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

function startSlash(st, ev, spec) {
  const b = st.boss;
  const sp = spec ?? patterns(b)[b.patIdx % patterns(b).length][b.slashIdx];
  const windup = sp.windup * (b.stage === 2 && !sp.counter ? CFG.phase2Speed : 1);
  b.mode = 'slash';
  b.slash = { kind: sp.kind, dir: sp.dir, windup, t: 0, startAt: st.time, impacted: false, resolved: false, counter: !!sp.counter, lock: null };
  ev.push({ type: 'windup', kind: sp.kind, dir: sp.dir, windup });
}

function updateBoss(st, dt, ev) {
  const b = st.boss;
  const p = st.player;

  if (b.mode !== 'broken' && b.mode !== 'rise' && st.time - b.lastGainAt > CFG.decayDelay) {
    b.posture = Math.max(0, b.posture - CFG.decayRate * dt);
  }

  if (b.mode === 'rest') {
    approach(st, CFG.bossSpeed, dt);
    b.timer -= dt;
    if (b.timer <= 0 && dist(p, b) <= CFG.bossKeep + 0.3) {
      b.slashIdx = 0;
      b.greed = 0;
      startSlash(st, ev);
    }
  } else if (b.mode === 'slash') {
    const sl = b.slash;
    sl.t += dt;
    if (sl.kind === 'slash' && sl.t < sl.windup) approach(st, CFG.bossLunge, dt);
    if (sl.kind === 'thrust' && !sl.lock && sl.t >= sl.windup - CFG.thrustLock) {
      const d = dist(p, b) || 1;
      sl.lock = { x: b.x, z: b.z, ux: (p.x - b.x) / d, uz: (p.z - b.z) / d };
      ev.push({ type: 'thrustlock' });
    }
    if (!sl.impacted && sl.t >= sl.windup) {
      sl.impacted = true;
      if (sl.kind === 'thrust') {
        b.x += sl.lock.ux * CFG.thrustDash;
        b.z += sl.lock.uz * CFG.thrustDash;
        clampArena(b);
      }
      ev.push({ type: 'impact', kind: sl.kind, dir: sl.dir });
    }
    const resolveAt = sl.windup + (sl.kind === 'slash' ? CFG.guardAfter : 0);
    if (!sl.resolved && sl.t >= resolveAt) resolveSlash(st, ev);
    if (st.phase !== 'fight' || b.mode !== 'slash' || b.slash !== sl) return;
    const recover = sl.kind === 'slash' ? CFG.slashRecover : CFG.dangerRecover;
    if (sl.resolved && sl.t >= sl.windup + recover) {
      if (sl.counter) {
        b.mode = 'rest';
        b.timer = 0.8;
        b.slash = null;
        return;
      }
      b.slashIdx += 1;
      if (b.slashIdx < patterns(b)[b.patIdx % patterns(b).length].length) {
        startSlash(st, ev);
      } else {
        b.mode = 'rest';
        b.timer = CFG.patternRest;
        b.slash = null;
        b.patIdx += 1;
      }
    }
  } else if (b.mode === 'stagger') {
    b.timer -= dt;
    if (b.timer <= 0) {
      b.mode = 'rest';
      b.timer = 0.6;
      b.patIdx += 1; // 진행 중이던 콤보는 끊긴다
    }
  } else if (b.mode === 'broken') {
    b.brokenLeft -= dt;
    if (b.brokenLeft <= 0) {
      b.mode = 'rest';
      b.timer = CFG.startRest;
      b.posture = CFG.recoverPosture;
      ev.push({ type: 'recover' });
    }
  } else if (b.mode === 'rise') {
    b.timer -= dt;
    if (b.timer <= 0) {
      b.mode = 'rest';
      b.timer = 1.0;
      ev.push({ type: 'rise' });
    }
  }
}

function resolveSlash(st, ev) {
  const { player: p, boss: b } = st;
  const sl = b.slash;
  sl.resolved = true;

  if (sl.kind === 'sweep') {
    if (dist(p, b) <= CFG.sweepReach) damage(st, ev, 'sweep');
    else dodged(st, ev, 'sweep');
    return;
  }
  if (sl.kind === 'thrust') {
    const L = sl.lock;
    const vx = p.x - L.x;
    const vz = p.z - L.z;
    const fwd = vx * L.ux + vz * L.uz;
    const lat = Math.abs(vx * L.uz - vz * L.ux);
    if (fwd >= 0 && fwd <= CFG.thrustReach && lat <= CFG.thrustWidth) damage(st, ev, 'thrust');
    else dodged(st, ev, 'thrust');
    return;
  }

  if (dist(p, b) > CFG.bossReach) {
    ev.push({ type: 'miss' });
    return;
  }
  const delta = p.guardAt - (sl.startAt + sl.windup); // 음수 = 타격보다 먼저 누름
  const inWindow = delta >= -CFG.guardBefore && delta <= CFG.guardAfter;
  if (inWindow && p.guardDir === sl.dir) {
    const perfect = delta >= -CFG.perfectBefore && delta <= CFG.perfectAfter;
    p.streak += 1;
    p.bestStreak = Math.max(p.bestStreak, p.streak);
    ev.push({ type: 'parry', dir: sl.dir, perfect, delta, streak: p.streak });
    gainPosture(st, perfect ? CFG.perfectPosture : CFG.parryPosture, ev);
    const last = b.slashIdx >= patterns(b)[b.patIdx % patterns(b).length].length - 1;
    if ((perfect || last) && b.mode === 'slash') {
      b.mode = 'stagger';
      b.timer = perfect ? CFG.staggerTime : CFG.lastParryOpening;
      b.slash = null;
      ev.push({ type: 'stagger', reason: perfect ? 'perfect' : 'last' });
    }
    return;
  }
  if (inWindow) ev.push({ type: 'wrongdir', dir: sl.dir, guard: p.guardDir });
  damage(st, ev, 'slash');
}

function dodged(st, ev, kind) {
  const b = st.boss;
  ev.push({ type: 'dodge', kind });
  b.mode = 'stagger';
  b.timer = CFG.dodgeOpening;
  b.slash = null;
  ev.push({ type: 'stagger', reason: 'dodge' });
}

function damage(st, ev, kind) {
  const { player: p, boss: b } = st;
  if (p.invuln > 0) {
    ev.push({ type: 'hit', absorbed: true, kind });
    return;
  }
  p.hp -= 1;
  p.invuln = CFG.invuln;
  p.streak = 0;
  const d = dist(p, b) || 1;
  p.x += ((p.x - b.x) / d) * CFG.knockback;
  p.z += ((p.z - b.z) / d) * CFG.knockback;
  clampArena(p);
  b.posture = Math.max(0, b.posture - CFG.hitPostureLoss);
  ev.push({ type: 'hit', hp: p.hp, kind });
  if (p.hp <= 0) {
    st.phase = 'dead';
    ev.push({ type: 'dead', kind });
  }
}
