import './style.css';
import * as THREE from 'three';
import { CFG, createDuel, stepDuel } from './rules/duel.js';
import { createInput } from './input.js';
import * as ui from './ui.js';

// ?hint=0 이면 보스 공격 방향 표시(HUD)를 끈다. 칼 자세만 보고 판단하는 모드.
const SHOW_HINT = new URLSearchParams(location.search).get('hint') !== '0';

/* ---------- 장면 ---------- */
const canvas = document.querySelector('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0e0f18);
scene.fog = new THREE.Fog(0x0e0f18, 14, 34);
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);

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

function makeSword(len, color) {
  const pivot = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, emissive: 0x000000, roughness: 0.35, metalness: 0.6 });
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, len, 0.05), mat);
  blade.position.y = len / 2;
  pivot.add(blade);
  return { pivot, mat };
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

/* ---------- 칼 자세 (rx, rz) ----------
   플레이어 로컬 +x = 화면 왼쪽 / 보스 로컬 +x = 화면 오른쪽 (서로 마주 봄) */
const PLAYER_POSE = {
  idle: { rx: 0.9, rz: 0 }, up: { rx: -0.1, rz: 0 },
  left: { rx: 0.1, rz: -1.4 }, right: { rx: 0.1, rz: 1.4 },
};
const BOSS_POSE = {
  idle: { rx: 1.1, rz: 0 }, broken: { rx: 1.6, rz: 0 },
  up: { w: { rx: -0.35, rz: 0 }, i: { rx: 2.0, rz: 0 } },
  left: { w: { rx: 0.2, rz: 1.5 }, i: { rx: 1.2, rz: -0.6 } },
  right: { w: { rx: 0.2, rz: -1.5 }, i: { rx: 1.2, rz: 0.6 } },
};

function follow(sword, target, rate, dt) {
  const k = 1 - Math.exp(-rate * dt);
  sword.pivot.rotation.x += (target.rx - sword.pivot.rotation.x) * k;
  sword.pivot.rotation.z += (target.rz - sword.pivot.rotation.z) * k;
}

/* ---------- 효과 ---------- */
const sparks = [];
function spawnSpark(pos, color) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.28, 24), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthTest: false }));
  m.position.copy(pos);
  m.quaternion.copy(camera.quaternion);
  m.userData.t = 0;
  scene.add(m);
  sparks.push(m);
}
let shake = 0;

/* ---------- 상태 ---------- */
const input = createInput();
let duel = createDuel();
let mode = 'check'; // check | duel
let endTimer = 0;
const stats = { parries: 0, hits: 0, deaths: 0, wins: 0 };
Object.assign(window, { renderer, __duel: () => duel, __stats: stats, __mode: () => mode });

function startDuel() {
  duel = createDuel();
  mode = 'duel';
  endTimer = 0;
  ui.showCheck(false);
  ui.setBossDir(null);
  ui.setHp(CFG.maxHp, CFG.maxHp);
  ui.setPosture(0, false);
  player.rig.rotation.x = 0;
}
function openCheck() { mode = 'check'; ui.showCheck(true); }
ui.bind({ onStart: startDuel, onOpenCheck: openCheck });
ui.showCheck(true);

function handle(events) {
  for (const e of events) {
    switch (e.type) {
      case 'windup': ui.setBossDir(SHOW_HINT ? e.dir : null); break;
      case 'parry':
        ui.setBossDir(null);
        ui.msg('패링!', 'good', 450);
        spawnSpark(new THREE.Vector3((duel.player.x + duel.boss.x) / 2, 1.5, (duel.player.z + duel.boss.z) / 2), 0xbfe0ff);
        shake = Math.max(shake, 0.2);
        stats.parries++;
        break;
      case 'wrongdir': ui.msg('방향 틀림', 'warn', 600); break;
      case 'hit':
        ui.setBossDir(null);
        if (!e.absorbed) { ui.flash(); shake = Math.max(shake, 0.45); stats.hits++; }
        break;
      case 'miss': ui.setBossDir(null); break;
      case 'break': ui.msg('일격! (X · Y · RT)', 'gold', 4500); break;
      case 'recover': ui.msg('자세 회복', 'warn', 700); break;
      case 'dead': ui.msg('쓰러졌다', 'bad', 1100); stats.deaths++; break;
      case 'win': ui.msg('승리', 'gold', 2200); stats.wins++; break;
    }
  }
}

/* ---------- 렌더 동기화 ---------- */
const CAM_BACK = 6.2; // 플레이어 뒤 거리
const CAM_SIDE = 1.5; // 어깨 너머 오프셋 (보스가 가려지지 않게)
const CAM_UP = 4.0; // 카메라 높이 (내 캐릭터가 보스를 가리지 않게)
const camBase = new THREE.Vector3(0, 3, 11);
const look = new THREE.Vector3();
let camInit = false;

function syncVisuals(dt, inp) {
  const p = duel.player;
  const b = duel.boss;

  player.root.position.set(p.x, 0, p.z);
  player.root.lookAt(b.x, 0, b.z);
  boss.root.position.set(b.x, 0, b.z);
  boss.root.lookAt(p.x, 0, p.z);

  // 플레이어: 조준 방향으로 칼 자세, 피격 중 깜빡임, 사망 시 쓰러짐
  follow(player.sword, PLAYER_POSE[p.aim ?? 'idle'], 22, dt);
  const guarding = duel.time - p.guardAt < 0.2;
  player.sword.mat.emissive.setHex(guarding ? 0xffffff : 0x000000);
  player.sword.mat.emissiveIntensity = guarding ? 0.9 : 0;
  player.root.visible = p.invuln <= 0 || Math.floor(duel.time * 14) % 2 === 0;
  const fall = duel.phase === 'dead' ? -Math.PI / 2 : 0;
  player.rig.rotation.x += (fall - player.rig.rotation.x) * (1 - Math.exp(-8 * dt));

  // 보스: 베기 준비 → 타격 자세, 붕괴 시 무릎 + 노란 점멸
  const sl = b.mode === 'slash' ? b.slash : null;
  let target = BOSS_POSE.idle;
  let rate = 6;
  let glow = 0;
  if (b.mode === 'broken') target = BOSS_POSE.broken;
  if (sl) {
    const P = BOSS_POSE[sl.dir];
    if (sl.t < sl.windup - 0.12) { target = P.w; rate = 7; glow = Math.min(1, sl.t / (sl.windup - 0.12)); }
    else { target = P.i; rate = 45; glow = 1; }
  }
  follow(boss.sword, target, rate, dt);
  boss.sword.mat.emissive.setHex(0xff3040);
  boss.sword.mat.emissiveIntensity = glow * 1.2;
  const broken = b.mode === 'broken';
  const sy = broken ? 0.72 : 1;
  boss.body.scale.y += (sy - boss.body.scale.y) * (1 - Math.exp(-10 * dt));
  boss.body.position.y = boss.bodyH * boss.body.scale.y;
  boss.bodyMat.emissive.setHex(broken ? 0xffd000 : 0x000000);
  boss.bodyMat.emissiveIntensity = broken ? 0.4 + 0.3 * Math.sin(duel.time * 14) : 0;
  boss.rig.position.y = 0;

  // 카메라: 플레이어 뒤에서 보스를 본다 (화면 좌/우 = 플레이어 좌/우)
  const dx = b.x - p.x;
  const dz = b.z - p.z;
  const d = Math.hypot(dx, dz) || 1;
  const fx = dx / d;
  const fz = dz / d;
  const tx = p.x - fx * CAM_BACK - fz * CAM_SIDE; // 오른쪽 벡터 = (-fz, fx)
  const tz = p.z - fz * CAM_BACK + fx * CAM_SIDE;
  if (!camInit) { camBase.set(tx, CAM_UP, tz); camInit = true; }
  const k = 1 - Math.exp(-9 * dt);
  camBase.x += (tx - camBase.x) * k;
  camBase.z += (tz - camBase.z) * k;
  camBase.y = CAM_UP;
  shake *= Math.exp(-12 * dt);
  camera.position.set(camBase.x + (Math.random() - 0.5) * shake, camBase.y + (Math.random() - 0.5) * shake, camBase.z);
  look.set(p.x + dx * 0.8, 1.1, p.z + dz * 0.8);
  camera.lookAt(look);

  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.userData.t += dt;
    const t = s.userData.t / 0.3;
    s.scale.setScalar(1 + t * 9);
    s.material.opacity = 1 - t;
    s.quaternion.copy(camera.quaternion);
    if (t >= 1) { scene.remove(s); s.geometry.dispose(); s.material.dispose(); sparks.splice(i, 1); }
  }

  ui.setAim(p.aim);
  ui.setHp(p.hp, CFG.maxHp);
  ui.setPosture(b.posture, broken);
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w / h < 1 ? 78 : 60;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

/* ---------- 루프 ---------- */
const timer = new THREE.Timer();
timer.connect(document);
const STEP = 1 / 60;

renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);
  const inp = input.poll();

  if (mode === 'check') {
    ui.updateCheck(inp);
    if (inp.startPressed) startDuel();
  } else if (inp.backPressed) {
    openCheck();
  } else {
    if (duel.phase === 'fight') {
      // 고정 간격으로 쪼개 판정을 일정하게 유지. 누름 입력은 첫 조각에만 준다.
      let left = dt;
      let first = true;
      while (left > 1e-6 && duel.phase === 'fight') {
        const h = Math.min(left, STEP);
        handle(stepDuel(duel, first ? inp : { ...inp, guardPressed: false, strikePressed: false }, h));
        first = false;
        left -= h;
      }
    } else {
      endTimer += dt;
      const limit = duel.phase === 'dead' ? 1.2 : 2.5; // 바로 재도전
      if (endTimer > limit || (endTimer > 0.4 && inp.anyPressed)) startDuel();
    }
    syncVisuals(dt, inp);
  }

  if (mode === 'check') syncVisuals(dt, inp); // 확인 화면 뒤에서도 장면은 살아 있게
  renderer.render(scene, camera);
});
