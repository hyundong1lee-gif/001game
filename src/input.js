// 입력: 게임패드(표준 매핑) + 키보드 보조. 매 프레임 poll()로 스냅샷을 얻는다.

const DEAD = 0.2;
const AIM_MIN = 0.5;
export const GUARD_BTNS = [0, 4, 5]; // A, LB, RB
export const STRIKE_BTNS = [2, 3, 7]; // X, Y, RT
const START_BTN = 9;
const BACK_BTN = 8;

// 오른쪽 스틱 → 'up' | 'left' | 'right' | null (아래는 사용 안 함)
export function classifyAim(x, y) {
  if (Math.hypot(x, y) < AIM_MIN) return null;
  const a = (Math.atan2(-y, x) * 180) / Math.PI; // 위 = 90°
  if (Math.abs(a) <= 50) return 'right';
  if (a > 50 && a < 130) return 'up';
  if (Math.abs(a) >= 130) return 'left';
  return null;
}

function deadzone(x, y) {
  const m = Math.hypot(x, y);
  if (m < DEAD) return { x: 0, y: 0 };
  const k = Math.min(1, (m - DEAD) / (1 - DEAD)) / m;
  return { x: x * k, y: y * k };
}

export function createInput() {
  const keys = new Set();
  const taps = new Set();
  let prev = [];

  window.addEventListener('keydown', (e) => {
    if (!keys.has(e.code)) taps.add(e.code);
    keys.add(e.code);
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  return {
    poll() {
      const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
      const pad = pads.find((p) => p && p.connected) || null;
      const ax = pad ? pad.axes : [];
      const lx = ax[0] || 0;
      const ly = ax[1] || 0;
      const rx = ax[2] || 0;
      const ry = ax[3] || 0;
      const btn = pad ? pad.buttons.map((b) => b.pressed) : [];
      const edge = (list) => list.some((i) => btn[i] && !prev[i]);
      const held = (list) => list.some((i) => btn[i]);
      const k = (c) => keys.has(c);
      const tap = (...cs) => cs.some((c) => taps.has(c));

      let move = deadzone(lx, -ly); // 스틱 위 = +y = 보스 쪽
      const kx = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0);
      const ky = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0);
      if (kx || ky) { const m = Math.hypot(kx, ky); move = { x: kx / m, y: ky / m }; }

      let aim = classifyAim(rx, ry);
      if (!aim) aim = k('ArrowUp') ? 'up' : k('ArrowLeft') ? 'left' : k('ArrowRight') ? 'right' : null;

      const snap = {
        pad: pad && { id: pad.id, mapping: pad.mapping, axes: Array.from(ax), buttons: btn },
        move,
        aim,
        rs: { x: rx, y: ry },
        ls: { x: lx, y: ly },
        guardPressed: edge(GUARD_BTNS) || tap('Space', 'KeyK'),
        strikePressed: edge(STRIKE_BTNS) || tap('KeyJ'),
        startPressed: edge([START_BTN]) || tap('Enter'),
        backPressed: edge([BACK_BTN]) || tap('Escape'),
        guardHeld: held(GUARD_BTNS) || k('Space') || k('KeyK'),
        strikeHeld: held(STRIKE_BTNS) || k('KeyJ'),
        anyPressed: btn.some((b, i) => b && !prev[i]) || taps.size > 0,
      };
      prev = btn;
      taps.clear();
      return snap;
    },
  };
}
