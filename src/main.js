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
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);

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

/* ---------- 사무라이 모델 (기본 도형 조합) ---------- */
const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0.05, emissive: 0x000000, ...o });
const put = (parent, geo, mat, x = 0, y = 0, z = 0, rot = null, scale = null) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) m.scale.set(scale[0], scale[1], scale[2]);
  parent.add(m);
  return m;
};
const steel = () => M(0xdfe6f0, { roughness: 0.22, metalness: 0.85 });
const GOLD = () => M(0xd4a62a, { roughness: 0.35, metalness: 0.8 });

// 카타나: 피벗 = 쥔 손 위치. 칼날은 +y, 손잡이는 -y.
function makeSword(len, { wrap = 0x1a1a22, guard = GOLD() } = {}) {
  const pivot = new THREE.Group();
  const bladeMat = steel();
  bladeMat.emissive = new THREE.Color(0x000000);
  put(pivot, new THREE.BoxGeometry(0.07, len - 0.12, 0.02), bladeMat, 0, 0.12 + (len - 0.12) / 2, 0); // 칼날
  put(pivot, new THREE.BoxGeometry(0.052, 0.02, 0.016), steel(), 0, len, 0); // 칼끝 쪽 각
  put(pivot, new THREE.BoxGeometry(0.008, len - 0.14, 0.018), M(0xffffff, { roughness: 0.1, metalness: 1 }), 0.018, 0.12 + (len - 0.12) / 2, 0); // 날 선
  put(pivot, new THREE.CylinderGeometry(0.1, 0.1, 0.02, 20), guard, 0, 0.12, 0); // 날밑(츠바)
  put(pivot, new THREE.CylinderGeometry(0.028, 0.028, 0.3, 10), M(wrap, { roughness: 0.9 }), 0, -0.04, 0); // 손잡이(츠카)
  put(pivot, new THREE.SphereGeometry(0.036, 10, 8), guard, 0, -0.2, 0); // 끝(카시라)
  const tip = new THREE.Object3D();
  tip.position.y = len;
  pivot.add(tip);
  return { pivot, mat: bladeMat, tip, len };
}

// 팔(어깨→팔꿈치→손): 두 개의 늘어나는 원기둥
function makeArm(parent, mat, r) {
  const g = new THREE.CylinderGeometry(r, r * 0.85, 1, 8);
  const upper = new THREE.Mesh(g, mat);
  const lower = new THREE.Mesh(g, mat);
  parent.add(upper, lower);
  return { upper, lower };
}

function finish(root, rig, squash, sword, mats, shoulders, sleeveMat, sleeveR) {
  squash.parent === rig || rig.add(squash);
  rig.add(sword.pivot);
  const arms = shoulders.map(() => makeArm(rig, sleeveMat, sleeveR));
  scene.add(root);
  return { root, rig, squash, sword, mats, shoulders, arms };
}

function makeSamurai() {
  const root = new THREE.Group(); // lookAt으로 상대를 향함 (+z가 정면)
  const rig = new THREE.Group();
  const sq = new THREE.Group(); // 몸통·다리 (무너질 때 웅크림)
  root.add(rig);
  rig.add(sq);
  const kimono = M(0x2f4fb0);
  const hakama = M(0x1b2557);
  const cream = M(0xe9dfc4);
  const skin = M(0xe2b48c);
  const hair = M(0x0d0d12);
  const dark = M(0x15151c);
  const mats = [kimono, hakama, cream, skin, hair, dark];

  // 하카마(넓은 바지) + 발
  put(sq, new THREE.CylinderGeometry(0.3, 0.44, 0.95, 18), hakama, 0, 0.5, 0);
  for (const x of [-0.15, 0.15]) put(sq, new THREE.BoxGeometry(0.16, 0.07, 0.3), dark, x, 0.035, 0.08);
  // 주름
  for (const x of [-0.12, 0, 0.12]) put(sq, new THREE.BoxGeometry(0.012, 0.8, 0.012), M(0x0f1640), x * 2.4, 0.55, 0.385 - Math.abs(x) * 0.9);
  // 몸통(기모노) + 오비 + 매듭
  put(sq, new THREE.CylinderGeometry(0.29, 0.27, 0.62, 18), kimono, 0, 1.26, 0, null, [1.12, 1, 0.86]);
  put(sq, new THREE.CylinderGeometry(0.295, 0.295, 0.14, 18), cream, 0, 0.97, 0, null, [1.12, 1, 0.86]);
  put(sq, new THREE.BoxGeometry(0.16, 0.12, 0.07), cream, 0, 0.97, -0.26);
  // 옷깃(V)
  for (const s of [-1, 1]) put(sq, new THREE.BoxGeometry(0.06, 0.4, 0.02), M(0xffffff), s * 0.07, 1.4, 0.245, [0, 0, -s * 0.38]);
  // 어깨 장식(가미시모 느낌) + 가문 문양
  for (const s of [-1, 1]) put(sq, new THREE.BoxGeometry(0.36, 0.05, 0.24), kimono, s * 0.31, 1.52, 0, [0, 0, -s * 0.28]);
  put(sq, new THREE.CylinderGeometry(0.045, 0.045, 0.01, 16), cream, 0, 1.42, 0.245, [Math.PI / 2, 0, 0]);
  // 목·머리
  put(sq, new THREE.CylinderGeometry(0.065, 0.075, 0.1, 10), skin, 0, 1.6, 0);
  put(sq, new THREE.SphereGeometry(0.14, 20, 16), skin, 0, 1.73, 0.01, null, [0.95, 1.05, 1]);
  put(sq, new THREE.SphereGeometry(0.152, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 1.745, -0.012); // 머리카락
  put(sq, new THREE.CylinderGeometry(0.03, 0.04, 0.12, 8), hair, 0, 1.9, -0.07, [-0.5, 0, 0]); // 상투
  put(sq, new THREE.SphereGeometry(0.04, 10, 8), hair, 0, 1.96, -0.11);
  put(sq, new THREE.TorusGeometry(0.146, 0.016, 8, 24), M(0xf4f4f4), 0, 1.775, 0, [Math.PI / 2, 0, 0]); // 하치마키
  put(sq, new THREE.BoxGeometry(0.05, 0.16, 0.012), M(0xf4f4f4), 0.05, 1.7, -0.16, [0.25, 0, 0.2]); // 묶은 끝
  put(sq, new THREE.BoxGeometry(0.05, 0.15, 0.012), M(0xf4f4f4), -0.04, 1.7, -0.16, [0.25, 0, -0.15]);
  for (const s of [-1, 1]) {
    put(sq, new THREE.BoxGeometry(0.04, 0.016, 0.02), dark, s * 0.052, 1.735, 0.14); // 눈
    put(sq, new THREE.BoxGeometry(0.055, 0.012, 0.02), hair, s * 0.052, 1.765, 0.138, [0, 0, s * 0.18]); // 눈썹
  }
  // 허리의 칼집(사야): 왼쪽 허리, 뒤로 뻗음
  const saya = new THREE.Group();
  saya.position.set(0.3, 0.98, -0.02);
  saya.rotation.x = -1.25;
  put(saya, new THREE.BoxGeometry(0.05, 0.95, 0.045), M(0x101018, { roughness: 0.4, metalness: 0.2 }), 0, 0.2, 0);
  put(saya, new THREE.BoxGeometry(0.056, 0.05, 0.05), GOLD(), 0, 0.68, 0);
  sq.add(saya);

  const sword = makeSword(1.3);
  sword.pivot.position.set(0, 0.95, 0.55);
  const f = finish(root, rig, sq, sword, mats, [{ x: 0.3, y: 1.48, z: 0, side: 1 }, { x: -0.3, y: 1.48, z: 0, side: -1 }], kimono, 0.075);
  return f;
}

function makeWarlord() {
  const root = new THREE.Group();
  const rig = new THREE.Group();
  const sq = new THREE.Group();
  root.add(rig);
  rig.add(sq);
  const red = M(0x9c1c28, { roughness: 0.45, metalness: 0.15 }); // 붉은 옻칠 갑옷
  const black = M(0x17141a, { roughness: 0.4, metalness: 0.25 });
  const cloth = M(0x2a1620);
  const bone = M(0xeee6d0);
  const mats = [red, black, cloth, bone];
  const gold = GOLD();

  // 다리: 하이다테(허벅지 갑옷) + 정강이
  for (const s of [-1, 1]) {
    put(sq, new THREE.CylinderGeometry(0.17, 0.14, 0.95, 10), cloth, s * 0.2, 0.5, 0);
    put(sq, new THREE.CylinderGeometry(0.18, 0.16, 0.42, 10), black, s * 0.2, 0.3, 0.02); // 정강이 보호대
    put(sq, new THREE.BoxGeometry(0.2, 0.08, 0.34), black, s * 0.2, 0.04, 0.08);
  }
  // 쿠사즈리(허리 아래 늘어진 판)
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    put(sq, new THREE.BoxGeometry(0.22, 0.4, 0.035), i % 2 ? red : black, Math.sin(a) * 0.46, 0.98, Math.cos(a) * 0.4, [0.12, a, 0]);
  }
  // 도(흉갑): 붉은 몸체 + 가로 띠 + 금 문장
  put(sq, new THREE.CylinderGeometry(0.43, 0.37, 0.78, 20), red, 0, 1.55, 0, null, [1.1, 1, 0.88]);
  for (let i = 0; i < 5; i++) put(sq, new THREE.CylinderGeometry(0.435 - i * 0.014, 0.435 - i * 0.014, 0.03, 20), i % 2 ? gold : black, 0, 1.25 + i * 0.15, 0, null, [1.1, 1, 0.88]);
  put(sq, new THREE.CylinderGeometry(0.1, 0.1, 0.02, 20), gold, 0, 1.66, 0.38, [Math.PI / 2, 0, 0]);
  put(sq, new THREE.CylinderGeometry(0.055, 0.055, 0.025, 20), black, 0, 1.66, 0.385, [Math.PI / 2, 0, 0]);
  // 소데(어깨 판): 3단
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) put(sq, new THREE.BoxGeometry(0.5 - i * 0.03, 0.07, 0.38), i % 2 ? black : red, s * (0.55 + i * 0.03), 1.93 - i * 0.09, 0, [0, 0, -s * (0.4 + i * 0.07)]);
  }
  // 목 보호대 + 얼굴 가면(멘포)
  put(sq, new THREE.CylinderGeometry(0.2, 0.26, 0.14, 16), black, 0, 2.0, 0);
  put(sq, new THREE.SphereGeometry(0.185, 20, 16), M(0x3a0e16, { roughness: 0.45 }), 0, 2.13, 0.02);
  for (const s of [-1, 1]) {
    put(sq, new THREE.BoxGeometry(0.085, 0.024, 0.03), M(0xffd24a, { emissive: 0xff9a00, emissiveIntensity: 1.2 }), s * 0.075, 2.17, 0.17, [0, 0, -s * 0.35]); // 눈
    put(sq, new THREE.ConeGeometry(0.014, 0.06, 6), bone, s * 0.06, 2.06, 0.17, [Math.PI, 0, 0]); // 송곳니
  }
  put(sq, new THREE.BoxGeometry(0.19, 0.018, 0.04), black, 0, 2.085, 0.175); // 입
  // 투구(카부토) + 시코로 + 마에다테(금 초승달)
  put(sq, new THREE.SphereGeometry(0.235, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), black, 0, 2.2, 0);
  for (let i = 0; i < 3; i++) put(sq, new THREE.CylinderGeometry(0.28 + i * 0.07, 0.24 + i * 0.07, 0.07, 20), i % 2 ? black : red, 0, 2.16 - i * 0.07, -0.04 - i * 0.02);
  put(sq, new THREE.BoxGeometry(0.05, 0.08, 0.3), gold, 0, 2.33, 0.04); // 투구 중앙 장식
  const crest = put(sq, new THREE.TorusGeometry(0.3, 0.03, 8, 28, Math.PI * 1.15), gold, 0, 2.5, 0.2, [0, 0, Math.PI * 0.925]);
  crest.scale.set(1, 1.15, 1);

  // 허리의 칼집
  const saya = new THREE.Group();
  saya.position.set(0.42, 1.0, -0.02);
  saya.rotation.x = -1.2;
  put(saya, new THREE.BoxGeometry(0.06, 1.1, 0.055), black, 0, 0.25, 0);
  put(saya, new THREE.BoxGeometry(0.068, 0.06, 0.062), gold, 0, 0.78, 0);
  sq.add(saya);

  const sword = makeSword(1.9, { wrap: 0x5a0f1a });
  sword.pivot.position.set(0, 1.4, 0.5);
  return finish(root, rig, sq, sword, mats, [{ x: 0.52, y: 1.83, z: 0, side: 1 }, { x: -0.52, y: 1.83, z: 0, side: -1 }], red, 0.095);
}

const _dir = new THREE.Vector3();
const _h = [new THREE.Vector3(), new THREE.Vector3()];
const _s = new THREE.Vector3();
const _e = new THREE.Vector3();
const _d = new THREE.Vector3();
const Y_AXIS = new THREE.Vector3(0, 1, 0);
function stretch(mesh, from, to) {
  _d.subVectors(to, from);
  const len = _d.length() || 0.001;
  mesh.position.copy(from).addScaledVector(_d, 0.5);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(Y_AXIS, _d.multiplyScalar(1 / len));
}
// 두 손이 칼 손잡이를 따라가게 팔을 다시 그린다
function updateArms(f) {
  const sw = f.sword.pivot;
  _dir.set(0, 1, 0).applyEuler(sw.rotation);
  _h[0].copy(sw.position).addScaledVector(_dir, 0.03);
  _h[1].copy(sw.position).addScaledVector(_dir, -0.1);
  f.shoulders.forEach((sh, i) => {
    _s.set(sh.x, sh.y * f.squash.scale.y, sh.z);
    _e.copy(_s).lerp(_h[i], 0.5);
    _e.x += sh.side * 0.13;
    _e.y -= 0.12;
    stretch(f.arms[i].upper, _s, _e);
    stretch(f.arms[i].lower, _e, _h[i]);
  });
}
const setGlow = (f, hex, k) => { for (const m of f.mats) { m.emissive.setHex(hex); m.emissiveIntensity = k; } };

const player = makeSamurai();
const boss = makeWarlord();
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
      s.scale.setScalar((1 + k * 5) * u.size);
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
      case 'stagger': setTimeout(() => ui.msg(e.reason === 'dodge' ? '회피 성공 — 반격!' : '반격 기회!', 'gold', 800), e.reason === 'dodge' ? 450 : 380); break;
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
        const s = makeSword(1.3);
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
const CAM_BACK = 4.9;
const CAM_SIDE = 2.1; // 어깨 너머 오프셋 (보스가 가려지지 않게)
const CAM_UP = 3.0;
const camBase = new THREE.Vector3(0, CAM_UP, 11);
const look = new THREE.Vector3();
const bossPos = new THREE.Vector3(0, 0, -3);
let baseFov = 50;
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
  boss.squash.scale.y = damp(boss.squash.scale.y, sy, 10, dt);
  let lean = b.mode === 'stagger' ? -0.3 : 0;
  if (sl?.kind === 'thrust') lean = sl.t < sl.windup ? -0.2 : 0.25;
  if (sl?.kind === 'sweep') lean = sl.t < sl.windup ? 0.15 : -0.1;
  lean -= bossRecoil * 0.15;
  if (bossDownT >= 0) { bossDownT += dt; lean = -1.45 * easeOutBounce(Math.min(1, bossDownT / 0.9)); } // 뒤로 쓰러짐
  boss.rig.rotation.x = damp(boss.rig.rotation.x, lean, bossDownT >= 0 ? 60 : 14, dt);
  bossFlash = Math.max(0, bossFlash - dt);
  if (bossFlash > 0) setGlow(boss, 0xffffff, 0.8);
  else if (broken) setGlow(boss, 0xffd000, 0.4 + 0.3 * Math.sin(duel.time * 14));
  else if (danger) setGlow(boss, 0xff1020, 0.35 + 0.25 * Math.sin(duel.time * 30));
  else if (b.stage === 2) setGlow(boss, 0x800010, 0.3);
  else setGlow(boss, 0x000000, 0);
  updateArms(boss);
  updateArms(player);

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
  look.set(p.x + dx * 0.85 - fz * -0.0, 1.25, p.z + dz * 0.85);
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
  baseFov = w / h < 1 ? 78 : 50;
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
