// 터치 입력: 왼쪽 화면 = 플로팅 가상 스틱(이동), 오른쪽 ◀ ▲ ▶ 버튼 = 방향 조준 + 방어(패링), 일격 버튼.

const STICK_R = 60; // 스틱 최대 반경(px)
const DEAD = 0.15;

export const isTouchDevice = () => navigator.maxTouchPoints > 0 || 'ontouchstart' in window;

export function createInput() {
  const zone = document.querySelector('#stick-zone');
  const base = document.querySelector('#stick-base');
  const knob = document.querySelector('#stick-knob');
  const dirBtns = [...document.querySelectorAll('.dirbtn')];
  const strikeBtn = document.querySelector('#strike-btn');

  let stickId = null;
  let origin = { x: 0, y: 0 };
  let move = { x: 0, y: 0 };
  const held = new Map(); // pointerId -> 방향
  let tapAim = null;
  let guardPressed = false;
  let strikePressed = false;
  let anyPressed = false;

  window.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('pointerdown', () => { anyPressed = true; }, true);

  // 이동 스틱
  zone.addEventListener('pointerdown', (e) => {
    if (stickId !== null) return;
    stickId = e.pointerId;
    try { zone.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
    origin = { x: e.clientX, y: e.clientY };
    base.style.cssText = `left:${origin.x}px;top:${origin.y}px;display:block`;
    knob.style.transform = 'translate(-50%,-50%)';
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickId) return;
    let dx = e.clientX - origin.x;
    let dy = e.clientY - origin.y;
    const m = Math.hypot(dx, dy);
    if (m > STICK_R) { dx *= STICK_R / m; dy *= STICK_R / m; }
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    const nx = dx / STICK_R;
    const ny = -dy / STICK_R; // 위 = 보스 쪽
    const mag = Math.hypot(nx, ny);
    move = mag < DEAD ? { x: 0, y: 0 } : { x: nx, y: ny };
  });
  const endStick = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    move = { x: 0, y: 0 };
    base.style.display = 'none';
  };
  zone.addEventListener('pointerup', endStick);
  zone.addEventListener('pointercancel', endStick);

  // 방향 버튼: 누르는 순간 그 방향으로 조준 + 방어
  for (const btn of dirBtns) {
    btn.addEventListener('pointerdown', (e) => {
      try { btn.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
      held.set(e.pointerId, btn.dataset.d);
      tapAim = btn.dataset.d;
      guardPressed = true;
      btn.classList.add('down');
    });
    const up = (e) => { held.delete(e.pointerId); btn.classList.remove('down'); };
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
  }
  strikeBtn.addEventListener('pointerdown', () => { strikePressed = true; });

  return {
    poll() {
      const heldDirs = [...held.values()];
      const snap = {
        move,
        aim: heldDirs.length ? heldDirs[heldDirs.length - 1] : tapAim,
        guardPressed,
        strikePressed,
        anyPressed,
      };
      tapAim = null; // 한 프레임 안에 눌렀다 뗀 탭도 방향이 전달되도록 래치
      guardPressed = false;
      strikePressed = false;
      anyPressed = false;
      return snap;
    },
  };
}
