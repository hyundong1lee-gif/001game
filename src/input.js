// 터치 입력: 왼쪽 화면 = 플로팅 가상 스틱(이동), 오른쪽 ▲ ◀ ▶ = 방향 조준 + 방어(패링), 공격 버튼.
// 손가락마다 따로 추적하므로 이동하면서 패링·공격을 동시에 할 수 있다.
// 터치 기기는 Touch Events(멀티터치에 안전), 그 외는 Pointer Events를 쓴다.

const STICK_R = 60; // 스틱 최대 반경(px)
const DEAD = 0.15;

export const isTouchDevice = () => navigator.maxTouchPoints > 0 || 'ontouchstart' in window;

export function createInput() {
  const zone = document.querySelector('#stick-zone');
  const base = document.querySelector('#stick-base');
  const knob = document.querySelector('#stick-knob');
  const attackBtn = document.querySelector('#attack-btn');

  let stickId = null;
  let origin = { x: 0, y: 0 };
  let move = { x: 0, y: 0 };
  const held = new Map(); // 손가락 id -> 방향 버튼 요소
  const attackIds = new Set();
  let tapAim = null;
  let guardPressed = false;
  let attackPressed = false;
  let anyPressed = false;

  function startStick(id, x, y) {
    if (stickId !== null) return;
    stickId = id;
    origin = { x, y };
    base.style.cssText = `left:${x}px;top:${y}px;display:block`;
    knob.style.transform = 'translate(-50%,-50%)';
  }
  function moveStick(x, y) {
    let dx = x - origin.x;
    let dy = y - origin.y;
    const m = Math.hypot(dx, dy);
    if (m > STICK_R) { dx *= STICK_R / m; dy *= STICK_R / m; }
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    const nx = dx / STICK_R;
    const ny = -dy / STICK_R; // 위 = 보스 쪽
    move = Math.hypot(nx, ny) < DEAD ? { x: 0, y: 0 } : { x: nx, y: ny };
  }
  function endStick() {
    stickId = null;
    move = { x: 0, y: 0 };
    base.style.display = 'none';
  }
  function pressDir(id, btn) {
    held.set(id, btn);
    tapAim = btn.dataset.d;
    guardPressed = true;
    btn.classList.add('down');
  }
  function pressAttack(id) {
    attackIds.add(id);
    attackPressed = true;
    attackBtn.classList.add('down');
  }
  function release(id) {
    if (id === stickId) endStick();
    const btn = held.get(id);
    if (btn) {
      held.delete(id);
      if (![...held.values()].includes(btn)) btn.classList.remove('down');
    }
    if (attackIds.delete(id) && attackIds.size === 0) attackBtn.classList.remove('down');
  }
  function releaseAll() {
    for (const id of [...held.keys(), ...attackIds, stickId]) if (id !== null) release(id);
  }

  window.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', releaseAll);

  if ('ontouchstart' in window) {
    const inControls = (e) => e.target instanceof Element && e.target.closest('#controls');
    window.addEventListener('touchstart', (e) => {
      anyPressed = true;
      if (!inControls(e)) return; // 메뉴 버튼 등은 기본 동작 유지
      e.preventDefault();
      for (const t of e.changedTouches) {
        const el = t.target instanceof Element ? t.target : null;
        if (el?.closest('.dirbtn')) pressDir(t.identifier, el.closest('.dirbtn'));
        else if (el?.closest('#attack-btn')) pressAttack(t.identifier);
        else if (el?.closest('#stick-zone')) startStick(t.identifier, t.clientX, t.clientY);
      }
    }, { passive: false });
    window.addEventListener('touchmove', (e) => {
      if (stickId === null) return;
      for (const t of e.changedTouches) if (t.identifier === stickId) moveStick(t.clientX, t.clientY);
      if (inControls(e)) e.preventDefault();
    }, { passive: false });
    const end = (e) => { for (const t of e.changedTouches) release(t.identifier); };
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
  } else {
    window.addEventListener('pointerdown', () => { anyPressed = true; }, true);
    const cap = (el, id) => { try { el.setPointerCapture(id); } catch { /* 합성 이벤트 */ } };
    zone.addEventListener('pointerdown', (e) => { cap(zone, e.pointerId); startStick(e.pointerId, e.clientX, e.clientY); });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) moveStick(e.clientX, e.clientY); });
    for (const btn of document.querySelectorAll('.dirbtn')) {
      btn.addEventListener('pointerdown', (e) => { cap(btn, e.pointerId); pressDir(e.pointerId, btn); });
    }
    attackBtn.addEventListener('pointerdown', (e) => { cap(attackBtn, e.pointerId); pressAttack(e.pointerId); });
    for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, (e) => release(e.pointerId));
  }

  return {
    poll() {
      const heldDirs = [...held.values()].map((b) => b.dataset.d);
      const snap = { move, aim: heldDirs.length ? heldDirs[heldDirs.length - 1] : tapAim, guardPressed, attackPressed, anyPressed };
      tapAim = null; // 한 프레임 안에 눌렀다 뗀 탭도 방향이 전달되도록 래치
      guardPressed = false;
      attackPressed = false;
      anyPressed = false;
      return snap;
    },
  };
}
