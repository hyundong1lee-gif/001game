import './style.css';
import * as THREE from 'three';
import { CFG, createDuel, stepDuel } from './rules/duel.js';
import { createInput, isTouchDevice } from './input.js';
import * as ui from './ui.js';
import * as sfx from './audio.js';

// ?hint=0 이면 타이밍 링·회피 안내를 끈다. 칼 자세와 소리만 보고 판단하는 모드.
const SHOW_HINT = new URLSearchParams(location.search).get('hint') !== '0';
const GLINT_LEAD = 0.25; // 타격 이 시간 전에 칼끝 번쩍 + 신호음

/* ---------- 장면 ---------- */
const canvas = document.querySelector('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0e0f18);
scene.fog = new THREE.Fog(0x0e0f18, 14, 34);
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 100);

scene.add(new THREE.HemisphereLight(0xaab4ff, 0x30303c, 1.6));
const sun = new THREE.DirectionalLight(0xfff0e0, 2.4);
sun.position.set(5, 9, 4);
scene.add(sun);

const R = CFG.arenaRadius;
const ground = new THREE.Mesh(new THREE.CircleGeometry(R + 0.5, 64), new THREE.MeshStandardMaterial({ color: 0x2a2a3a, roughness: 0.9 }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
for (const r of [3, 6, R]) {
  const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + (r === R ? 0.15 : 0.04), 96), new THREE.MeshBasicMaterial({ color: r === R ? 0x6a6aa0 : 0x3a3a52, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.01;
  scene.add(ring);
}

// 빛 번짐 텍스처 (파티클·칼끝 번쩍)
const GLOW = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.3, 'rgba(255,255,255,.7)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const glowMat = (color, opacity = 1) => new THREE.SpriteMaterial({ map: GLOW, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });

function makeSword(len, color) {
  const pivot = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, emissive: 0x000000, roughness: 0.35, metalness: 0.6 });
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, len, 0.05), mat);
  blade.position.y = len / 2;
  pivot.add(blade);
  const tip = new THREE.Object3D();
  tip.position.y = len;
  pivot.add(tip);
  return { pivot, mat, tip, len };
}

function makeFighter({ color, radius, length, swordLen, swordColor, handY, handZ }) {
  const root = new THREE.Group(); // lookAt으로 상대를 향함 (+z가 정면)
  const rig = new THREE.Group();
  root.add(rig);
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.6, emissive: 0x000000 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 4, 16), bodyMat);
  const bodyH = radius + length / 2;
  body.position.y = bodyH;
  rig.add(body);
  const eye = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.2, 0.1, 0.1), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  eye.position.set(0, bodyH + length * 0.35, radius * 0.95);
  rig.add(eye);
  const sword = makeSword(swordLen, swordColor);
  sword.pivot.position.set(0, handY, handZ);
  rig.add(sword.pivot);
  scene.add(root);
  return { root, rig, body, bodyMat, bodyH, sword };
}

const player = makeFighter({ color: 0x4aa3ff, radius: 0.4, length: 1.0, swordLen: 1.3, swordColor: 0xdde6ff, handY: 0.9, handZ: 0.55 });
const boss = makeFighter({ color: 0xb03040, radius: 0.55, length: 1.3, swordLen: 1.9, swordColor: 0xcfd3e0, handY: 1.4, handZ: 0.5 });
const hat = new THREE.Mesh(new THREE.ConeGeometry(0.85, 0.5, 20), new THREE.MeshStandardMaterial({ color: 0x2a2024 }));
hat.position.y = 2.55;
boss.rig.add(hat);
const glint = new THREE.Sprite(glowMat(0xffffff, 0));
scene.add(glint);
// 찌르기 경로 표시 (방향 고정 후)
const thrustLine = new THREE.Mesh(new THREE.PlaneGeometry(CFG.thrustWidth * 2, CFG.thrustReach), new THREE.MeshBasicMaterial({ color: 0xff2a3a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
thrustLine.rotation.x = -Math.PI / 2;
const thrustHolder = new THREE.Group();
thrustHolder.add(thrustLine);
thrustLine.position.set(0, 0.03, CFG.thrustReach / 2);
scene.add(thrustHolder);
// 휘두르기 범위 표시
const sweepRing = new THREE.Mesh(new THREE.RingGeometry(CFG.sweepReach - 0.08, CFG.sweepReach, 64), new THREE.MeshBasicMaterial({ color: 0xff2a3a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
sweepRing.rotation.x = -Math.PI / 2;
sweepRing.position.y = 0.03;
scene.add(sweepRing);

/* ---------- 칼 자세 (rx, rz) ----------
   플레이어 로컬 +x = 화면 왼쪽 / 보스 로컬 +x = 화면 오른쪽 (서로 마주 봄) */
const PLAYER_POSE = {
  idle: { rx: 0.9, rz: 0 }, up: { rx: -0.1, rz: 0 },
  left: { rx: 0.1, rz: -1.4 }, right: { rx: 0.1, rz: 1.4 },
  raise: { rx: -0.7, rz: 0.3 }, cut: { rx: 2.2, rz: -0.2 },
};
const BOSS_POSE = {
  idle: { rx: 1.1, rz: 0 }, broken: { rx: 1.7, rz: 0.3 }, stagger: { rx: -0.8, rz: 0.6 },
  up: { w: { rx: -0.35, rz: 0 }, i: { rx: 2.0, rz: 0 } },
  left: { w: { rx: 0.2, rz: 1.5 }, i: { rx: 1.2, rz: -0.6 } },
  right: { w: { rx: 0.2, rz: -1.5 }, i: { rx: 1.2, rz: 0.6 } },
  sweep: { w: { rx: 0.5, rz: -2.1 }, i: { rx: 0.5, rz: 2.1 } },
  thrust: { w: { rx: 1.57, rz: 0 }, i: { rx: 1.57, rz: 0 } },
};

function follow(sword, target, rate, dt) {
  const k = 1 - Math.exp(-rate * dt);
  sword.pivot.rotation.x += (target.rx - sword.pivot.rotation.x) * k;
  sword.pivot.rotation.z += (target.rz - sword.pivot.rotation.z) * k;
}
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const easeOutBounce = (x) => {
  const n = 7.5625, d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
  return n * (x -= 2.625 / d) * x + 0.984375;
};

/* ---------- 효과 ---------- */
const parts = [];
const tmp = new THREE.Vector3();
function burst(pos, color, n, speed, size) {
  for (let i = 0; i < n; i++) {
    const s = new THREE.Sprite(glowMat(color));
    s.position.copy(pos);
    const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.1, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random()));
    s.userData = { v, t: 0, life: 0.3 + Math.random() * 0.25, size: size * (0.5 + Math.random()) };
    s.scale.setScalar(s.userData.size);
    scene.add(s);
    parts.push(s);
  }
}
function shock(pos, color, size = 1) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.28, 32), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthTest: false }));
  m.position.copy(pos);
  m.userData = { t: 0, ring: true, size };
  scene.add(m);
  parts.push(m);
}
function updateParts(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const s = parts[i];
    const u = s.userData;
    u.t += dt;
    if (u.ring) {
      const k = u.t / 0.3;
      s.scale.setScalar((1 + k * 10) * u.size);
      s.material.opacity = 1 - k;
      s.quaternion.copy(camera.quaternion);
      if (k >= 1) { scene.remove(s); s.geometry.dispose(); s.material.dispose(); parts.splice(i, 1); }
      continue;
    }
    u.v.y -= 9 * dt;
    s.position.addScaledVector(u.v, dt);
    const k = u.t / u.life;
    s.material.opacity = 1 - k;
    s.scale.setScalar(u.size * (1 - k * 0.5));
    if (k >= 1) { scene.remove(s); s.material.dispose(); parts.splice(i, 1); }
  }
}
const vibrate = (ms) => navigator.vibrate?.(ms);

/* ---------- 상태 ---------- */
const input = createInput();
let duel = createDuel();
let mode = 'menu'; // menu | duel
let endTimer = 0;
let hitstop = 0;
let slowmo = 0; // 남은 슬로모션 시간(실시간)
let shake = 0;
let punch = 0; // 카메라 줌 펀치
let playerRecoil = 0;
let bossRecoil = 0;
let bossFlash = 0;
let parryDir = null;
let parryAt = -99;
let parryPerfect = false;
let glinted = null;
let deathT = -1;
let bossDownT = -1;
let thrown = null;
const stats = { parries: 0, perfects: 0, hits: 0, deaths: 0, wins: 0, dodges: 0 };
Object.assign(window, { renderer, __duel: () => duel, __stats: stats, __mode: () => mode });

function resetVisuals() {
  player.rig.rotation.set(0, 0, 0);
  player.rig.position.set(0, 0, 0);
  player.sword.pivot.visible = true;
  boss.rig.rotation.set(0, 0, 0);
  if (thrown) { scene.remove(thrown); thrown = null; }
  deathT = -1;
  bossDownT = -1;
  hitstop = 0;
  slowmo = 0;
  ui.setDead(false);
  ui.setDanger(null);
}

function startDuel() {
  sfx.unlock();
  duel = createDuel();
  mode = 'duel';
  endTimer = 0;
  resetVisuals();
  ui.showMenu(false);
  ui.setTries(stats.deaths + 1);
  ui.setStreak(0);
}
function openMenu() { mode = 'menu'; ui.showMenu(true); }
async function goLandscape() {
  try {
    await document.documentElement.requestFullscreen?.();
    await screen.orientation?.lock?.('landscape');
  } catch { /* 지원하지 않는 브라우저는 직접 돌리면 된다 */ }
}
ui.bind({ onStart: () => { goLandscape(); startDuel(); }, onMenu: openMenu, onLandscape: goLandscape, touch: isTouchDevice() });
ui.showMenu(true);

const mid = () => tmp.set((duel.player.x + duel.boss.x) / 2, 1.5, (duel.player.z + duel.boss.z) / 2).clone();
const bossChest = () => new THREE.Vector3(duel.boss.x, 1.5, duel.boss.z);
const playerChest = () => new THREE.Vector3(duel.player.x, 1.1, duel.player.z);

function handle(events) {
  for (const e of events) {
    switch (e.type) {
      case 'windup':
        glinted = null;
        if (e.kind !== 'slash') { sfx.danger(); ui.setDanger(e.kind, SHOW_HINT); }
        break;
      case 'parry': {
        const P = e.perfect;
        hitstop = P ? 0.13 : 0.07;
        shake = Math.max(shake, P ? 0.28 : 0.16);
        punch = P ? 7 : 4;
        playerRecoil = 1;
        bossRecoil = P ? 1.4 : 1;
        parryDir = e.dir;
        parryAt = duel.time;
        parryPerfect = P;
        const at = mid();
        burst(at, P ? 0xffe14d : 0xbfe0ff, P ? 26 : 14, P ? 7 : 5, P ? 0.35 : 0.25);
        shock(at, P ? 0xffe14d : 0xbfe0ff, P ? 1.4 : 1);
        if (P) ui.flashWhite();
        sfx.clang(P);
        vibrate(P ? 45 : 25);
        ui.msg(P ? '완벽!' : '패링', P ? 'perfect' : 'good', P ? 550 : 400);
        ui.setStreak(e.streak);
        stats.parries++;
        if (P) stats.perfects++;
        break;
      }
      case 'stagger': setTimeout(() => ui.msg('반격 기회!', 'gold', 600), 380); break;
      case 'wrongdir': ui.msg('방향 틀림', 'warn', 600); break;
      case 'hit':
        ui.setDanger(null);
        if (e.absorbed) break;
        hitstop = 0.06;
        ui.flash();
        shake = Math.max(shake, 0.5);
        burst(playerChest(), 0xff4d5e, 12, 4, 0.25);
        sfx.hit();
        vibrate(70);
        ui.setStreak(0);
        if (e.kind !== 'slash' && e.hp > 0) ui.msg(e.kind === 'sweep' ? '뒤로 피해야 했다' : '옆으로 피해야 했다', 'bad', 800);
        stats.hits++;
        break;
      case 'dodge':
        ui.setDanger(null);
        ui.msg('회피!', 'good', 450);
        sfx.dodge();
        stats.dodges++;
        break;
      case 'impact':
        if (e.kind === 'sweep') shock(new THREE.Vector3(duel.boss.x, 0.3, duel.boss.z), 0xff6070, 2.5);
        if (e.kind !== 'slash') sfx.swing();
        break;
      case 'attack': sfx.swing(); break;
      case 'attackhit':
        bossFlash = 0.1;
        hitstop = e.opening ? 0.06 : 0.035;
        burst(bossChest(), 0xffffff, e.opening ? 14 : 8, 4, 0.2);
        sfx.slashHit();
        vibrate(15);
        if (e.opening) ui.msg('반격!', 'gold', 450);
        break;
      case 'deflect':
        burst(mid(), 0xffb347, 12, 5, 0.25);
        shock(mid(), 0xffb347);
        sfx.clang(false);
        ui.msg('튕겨냄! 욕심은 금물', 'warn', 900);
        break;
      case 'break':
        ui.setDanger(null);
        sfx.breakSfx();
        ui.msg('자세 붕괴! 일격을 넣어라', 'gold', 1600);
        break;
      case 'recover': ui.msg('자세 회복', 'warn', 700); break;
      case 'deathblow':
        hitstop = 0.3;
        slowmo = 0.6;
        punch = 12;
        shake = 0.6;
        ui.flashWhite();
        burst(bossChest(), 0xff2a3a, 40, 8, 0.35);
        shock(bossChest(), 0xffffff, 2);
        sfx.deathblow();
        vibrate([60, 40, 120]);
        break;
      case 'phase2': setTimeout(() => ui.msg('2막 — 다시 일어선다', 'bad', 1800), 500); break;
      case 'rise': break;
      case 'dead': {
        deathT = 0;
        slowmo = 0.9;
        ui.setDead(true);
        ui.setDanger(null);
        sfx.death();
        // 칼이 손에서 튕겨 나간다
        const s = makeSword(1.3, 0xdde6ff);
        player.sword.pivot.getWorldPosition(s.pivot.position);
        s.pivot.userData = { v: new THREE.Vector3((Math.random() - 0.5) * 3, 5, (Math.random() - 0.5) * 3), spin: 14 };
        scene.add(s.pivot);
        thrown = s.pivot;
        player.sword.pivot.visible = false;
        stats.deaths++;
        break;
      }
      case 'win':
        bossDownT = 0;
        setTimeout(() => ui.msg('승리', 'gold', 2600), 600);
        stats.wins++;
        break;
    }
  }
}

/* ---------- 렌더 동기화 ---------- */
const CAM_BACK = 6.2;
const CAM_SIDE = 1.5; // 어깨 너머 오프셋 (보스가 가려지지 않게)
const CAM_UP = 4.0;
const camBase = new THREE.Vector3(0, CAM_UP, 11);
const look = new THREE.Vector3();
const bossPos = new THREE.Vector3(0, 0, -3);
let baseFov = 55;
let camInit = false;

function syncVisuals(dt) {
  const p = duel.player;
  const b = duel.boss;
  const sl = b.mode === 'slash' ? b.slash : null;

  // 위치
  player.root.position.x = damp(player.root.position.x, p.x, 30, dt);
  player.root.position.z = damp(player.root.position.z, p.z, 30, dt);
  bossPos.set(damp(bossPos.x, b.x, 28, dt), 0, damp(bossPos.z, b.z, 28, dt));
  boss.root.position.copy(bossPos);
  player.root.lookAt(bossPos.x, 0, bossPos.z);
  if (sl?.kind === 'thrust' && sl.lock) boss.root.lookAt(bossPos.x + sl.lock.ux, 0, bossPos.z + sl.lock.uz);
  else if (duel.phase !== 'won') boss.root.lookAt(player.root.position.x, 0, player.root.position.z);

  /* 플레이어 */
  const aimShown = duel.time - p.lastAimAt < 0.3 ? p.lastAim : null;
  const blocking = duel.time - parryAt < 0.28 && parryDir;
  if (deathT >= 0) {
    deathT += dt;
    const k = Math.min(1, deathT / 0.7);
    player.rig.rotation.x = -1.5 * easeOutBounce(k);
    player.rig.position.z = -0.6 * Math.min(1, deathT / 0.3);
  } else {
    if (p.attackT >= 0) follow(player.sword, p.attackT < CFG.attackHitAt ? PLAYER_POSE.raise : PLAYER_POSE.cut, p.attackT < CFG.attackHitAt ? 30 : 60, dt);
    else if (blocking) follow(player.sword, PLAYER_POSE[parryDir], 70, dt);
    else follow(player.sword, PLAYER_POSE[aimShown ?? 'idle'], 22, dt);
    playerRecoil = damp(playerRecoil, 0, 10, dt);
    const lunge = p.attackT >= 0 ? Math.sin(Math.min(1, p.attackT / CFG.attackTime) * Math.PI) * 0.45 : 0;
    player.rig.position.z = lunge - playerRecoil * 0.35;
    player.rig.rotation.x = -playerRecoil * 0.15;
  }
  const guardFlash = duel.time - p.guardAt < 0.15 || blocking;
  player.sword.mat.emissive.setHex(blocking && parryPerfect ? 0xffd040 : 0xffffff);
  player.sword.mat.emissiveIntensity = guardFlash ? 1 : 0;
  player.root.visible = deathT >= 0 || p.invuln <= 0 || Math.floor(duel.time * 14) % 2 === 0;
  if (thrown) {
    const u = thrown.userData;
    if (thrown.position.y > 0.05 || u.v.y > 0) {
      u.v.y -= 14 * dt;
      thrown.position.addScaledVector(u.v, dt);
      thrown.rotation.x += u.spin * dt;
      if (thrown.position.y <= 0.05) { thrown.position.y = 0.05; thrown.rotation.set(Math.PI / 2, 0, Math.random() * 3); u.v.set(0, 0, 0); }
    }
  }

  /* 보스 */
  let target = BOSS_POSE.idle;
  let rate = 10;
  let danger = 0;
  if (b.mode === 'broken' || b.mode === 'rise') target = BOSS_POSE.broken;
  if (b.mode === 'stagger') { target = BOSS_POSE.stagger; rate = 40; }
  if (sl) {
    const P = BOSS_POSE[sl.kind === 'slash' ? sl.dir : sl.kind];
    const swingAt = sl.windup - 0.08;
    // 딱딱 끊어지게: 준비 자세로 빠르게 → 멈춤 → 번쩍 → 순식간에 휘두름
    if (sl.t < swingAt) { target = P.w; rate = 28; } else { target = P.i; rate = 70; }
    if (sl.kind !== 'slash' && sl.t < sl.windup) danger = 1;
    if (glinted !== sl.startAt && sl.t >= sl.windup - GLINT_LEAD && sl.t < sl.windup) {
      glinted = sl.startAt;
      sfx.glint();
    }
  }
  if (bossRecoil > 0.01) { target = BOSS_POSE.stagger; rate = 50; }
  follow(boss.sword, target, rate, dt);
  bossRecoil = damp(bossRecoil, 0, 9, dt);

  // 칼끝 번쩍
  const gk = sl ? (sl.t - (sl.windup - GLINT_LEAD)) / 0.12 : -1;
  const gOn = gk >= 0 && gk < 1;
  boss.sword.tip.getWorldPosition(glint.position);
  glint.material.color.setHex(sl?.kind === 'slash' ? 0xffffff : 0xff3040);
  glint.material.opacity = gOn ? 1 - gk : 0;
  glint.scale.setScalar(gOn ? 0.6 + gk * 1.6 : 0.01);
  boss.sword.mat.emissive.setHex(danger ? 0xff2030 : 0xff6040);
  boss.sword.mat.emissiveIntensity = danger ? 1.2 : sl && sl.t >= sl.windup - GLINT_LEAD && sl.t < sl.windup + 0.05 ? 0.8 : 0;

  // 몸: 경직·붕괴·2막·쓰러짐
  const broken = b.mode === 'broken' || b.mode === 'rise';
  const sy = broken ? 0.72 : 1;
  boss.body.scale.y = damp(boss.body.scale.y, sy, 10, dt);
  boss.body.position.y = boss.bodyH * boss.body.scale.y;
  let lean = b.mode === 'stagger' ? -0.3 : 0;
  if (sl?.kind === 'thrust') lean = sl.t < sl.windup ? -0.2 : 0.25;
  if (sl?.kind === 'sweep') lean = sl.t < sl.windup ? 0.15 : -0.1;
  lean -= bossRecoil * 0.15;
  if (bossDownT >= 0) { bossDownT += dt; lean = -1.45 * easeOutBounce(Math.min(1, bossDownT / 0.9)); } // 뒤로 쓰러짐
  boss.rig.rotation.x = damp(boss.rig.rotation.x, lean, bossDownT >= 0 ? 60 : 14, dt);
  bossFlash = Math.max(0, bossFlash - dt);
  if (bossFlash > 0) { boss.bodyMat.emissive.setHex(0xffffff); boss.bodyMat.emissiveIntensity = 0.8; }
  else if (broken) { boss.bodyMat.emissive.setHex(0xffd000); boss.bodyMat.emissiveIntensity = 0.4 + 0.3 * Math.sin(duel.time * 14); }
  else if (danger) { boss.bodyMat.emissive.setHex(0xff1020); boss.bodyMat.emissiveIntensity = 0.35 + 0.25 * Math.sin(duel.time * 30); }
  else if (b.stage === 2) { boss.bodyMat.emissive.setHex(0x800010); boss.bodyMat.emissiveIntensity = 0.3; }
  else boss.bodyMat.emissiveIntensity = 0;

  // 바닥 경고: 찌르기 경로 / 휘두르기 범위
  const showLine = sl?.kind === 'thrust' && sl.lock && sl.t < sl.windup + 0.1;
  if (showLine) { thrustHolder.position.set(sl.lock.x, 0, sl.lock.z); thrustHolder.lookAt(sl.lock.x + sl.lock.ux, 0, sl.lock.z + sl.lock.uz); }
  thrustLine.material.opacity = showLine ? 0.35 : 0;
  const showSweep = sl?.kind === 'sweep' && sl.t < sl.windup;
  sweepRing.position.set(b.x, 0.03, b.z);
  sweepRing.material.opacity = showSweep ? 0.3 + 0.3 * Math.sin(duel.time * 25) : 0;

  /* 카메라: 플레이어 뒤에서 보스를 본다 (화면 좌/우 = 플레이어 좌/우) */
  const dx = b.x - p.x;
  const dz = b.z - p.z;
  const d = Math.hypot(dx, dz) || 1;
  const fx = dx / d;
  const fz = dz / d;
  const tx = p.x - fx * CAM_BACK - fz * CAM_SIDE; // 오른쪽 벡터 = (-fz, fx)
  const tz = p.z - fz * CAM_BACK + fx * CAM_SIDE;
  if (!camInit) { camBase.set(tx, CAM_UP, tz); camInit = true; }
  camBase.x = damp(camBase.x, tx, 9, dt);
  camBase.z = damp(camBase.z, tz, 9, dt);
  camera.position.set(camBase.x + (Math.random() - 0.5) * shake, CAM_UP + (Math.random() - 0.5) * shake, camBase.z);
  look.set(p.x + dx * 0.8, 1.1, p.z + dz * 0.8);
  camera.lookAt(look);
  camera.fov = baseFov - punch;
  camera.updateProjectionMatrix();

  updateParts(dt);

  // HUD
  let cueDir = null;
  let progress = null;
  if (SHOW_HINT && sl?.kind === 'slash' && !sl.resolved) { cueDir = sl.dir; progress = Math.min(1, sl.t / sl.windup); }
  ui.setButtons(aimShown, cueDir, progress);
  ui.setHp(p.hp, CFG.maxHp);
  ui.setLives(b.lives, CFG.bossLives);
  ui.setPosture(duel.phase === 'won' ? 0 : b.posture, b.mode === 'broken' && duel.phase === 'fight');
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  baseFov = w / h < 1 ? 78 : 55;
}
window.addEventListener('resize', resize);
resize();

/* ---------- 루프 ---------- */
const timer = new THREE.Timer();
timer.connect(document);
const STEP = 1 / 60;

renderer.setAnimationLoop(() => {
  timer.update();
  const real = Math.min(Math.max(timer.getDelta(), 0), 0.1);
  const inp = input.poll();
  const portrait = window.innerHeight > window.innerWidth;

  // 히트스톱: 잠깐 멈춤 / 슬로모션: 죽음·일격 연출
  let dt = real;
  if (hitstop > 0) { hitstop -= real; dt = 0; }
  else if (slowmo > 0) { slowmo -= real; dt = real * 0.3; }
  shake *= Math.exp(-12 * real);
  punch = damp(punch, 0, 8, real);

  if (mode === 'duel' && !portrait) {
    if (duel.phase === 'fight') {
      // 고정 간격으로 쪼개 판정을 일정하게 유지. 누름 입력은 첫 조각에만 준다.
      let left = dt;
      let first = true;
      while (left > 1e-6 && duel.phase === 'fight') {
        const h = Math.min(left, STEP);
        handle(stepDuel(duel, first ? inp : { ...inp, guardPressed: false, attackPressed: false }, h));
        first = false;
        left -= h;
      }
      if (dt === 0 && (inp.guardPressed || inp.attackPressed)) handle(stepDuel(duel, inp, 0)); // 히트스톱 중 입력도 놓치지 않게
    } else {
      endTimer += real;
      const limit = duel.phase === 'dead' ? 2.2 : 3.5; // 바로 재도전
      if (endTimer > limit || (endTimer > 1.0 && inp.anyPressed)) startDuel();
    }
  }
  syncVisuals(dt);
  renderer.render(scene, camera);
});
