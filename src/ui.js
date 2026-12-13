// HTML 오버레이: 게임패드 확인 화면 + HUD

const $ = (s) => document.querySelector(s);
const BTN_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', '↑', '↓', '←', '→', 'Home'];
const AXIS_NAMES = ['LX', 'LY', 'RX', 'RY'];
const AIM_TEXT = { up: '위', left: '왼쪽', right: '오른쪽' };

const el = {
  check: $('#check'), hud: $('#hud'), status: $('#pad-status'), aimText: $('#aim-text'),
  dotL: $('#dot-l'), dotR: $('#dot-r'), axes: $('#axes'), btns: $('#btns'),
  actGuard: $('#act-guard'), actStrike: $('#act-strike'),
  posture: $('#posture-fill'), hp: $('#hp'), dirs: [...document.querySelectorAll('#dirs i')],
  msg: $('#msg'), flash: $('#flash'),
};

let axisRows = [];
let btnCells = [];
let msgTimer = 0;

export function bind({ onStart, onOpenCheck }) {
  $('#start').addEventListener('click', onStart);
  $('#open-check').addEventListener('click', onOpenCheck);
  $('#fs').addEventListener('click', () => {
    const d = document.documentElement;
    if (document.fullscreenElement) document.exitFullscreen();
    else d.requestFullscreen?.().catch(() => {});
  });
}

function buildAxes(n) {
  el.axes.innerHTML = '';
  axisRows = [];
  for (let i = 0; i < n; i++) {
    const row = document.createElement('div');
    row.innerHTML = `<span>${AXIS_NAMES[i] ?? 'Axis' + i}</span><div class="track"><div class="fill"></div></div><span class="v">0.00</span>`;
    el.axes.append(row);
    axisRows.push({ fill: row.querySelector('.fill'), v: row.querySelector('.v') });
  }
}

function buildButtons(n) {
  el.btns.innerHTML = '';
  btnCells = [];
  for (let i = 0; i < n; i++) {
    const c = document.createElement('span');
    c.innerHTML = `${BTN_NAMES[i] ?? 'B' + i}<small>#${i}</small>`;
    el.btns.append(c);
    btnCells.push(c);
  }
}

const stickPos = (dot, x, y) => {
  dot.style.left = `${50 + Math.max(-1, Math.min(1, x)) * 40}%`;
  dot.style.top = `${50 + Math.max(-1, Math.min(1, y)) * 40}%`;
};

export function updateCheck(inp) {
  const pad = inp.pad;
  if (!pad) {
    el.status.className = 'status warn';
    el.status.textContent = '게임패드 없음. 패드의 버튼을 아무거나 눌러 주세요. (연결해도 버튼을 누르기 전에는 브라우저가 알려주지 않습니다)';
  } else {
    const std = pad.mapping === 'standard';
    el.status.className = 'status ' + (std ? 'ok' : 'warn');
    el.status.textContent = `연결됨: ${pad.id} · mapping: ${pad.mapping || '비표준'}` + (std ? '' : ' · 버튼 번호가 다를 수 있음(아래 #번호 확인)');
    if (axisRows.length !== pad.axes.length) buildAxes(pad.axes.length);
    if (btnCells.length !== pad.buttons.length) buildButtons(pad.buttons.length);
    pad.axes.forEach((v, i) => {
      const r = axisRows[i];
      r.v.textContent = v.toFixed(2);
      r.fill.style.left = v < 0 ? `${50 + v * 50}%` : '50%';
      r.fill.style.width = `${Math.abs(v) * 50}%`;
    });
    pad.buttons.forEach((on, i) => btnCells[i].classList.toggle('on', on));
  }
  stickPos(el.dotL, inp.ls.x, inp.ls.y);
  stickPos(el.dotR, inp.rs.x, inp.rs.y);
  el.aimText.textContent = AIM_TEXT[inp.aim] ?? '없음';
  el.actGuard.classList.toggle('on', inp.guardHeld);
  el.actStrike.classList.toggle('on', inp.strikeHeld);
}

export function showCheck(on) { el.check.hidden = !on; el.hud.hidden = on; }

export function setPosture(v, full) {
  el.posture.style.width = `${Math.min(100, v)}%`;
  el.posture.classList.toggle('full', full);
}

export function setHp(hp, max) {
  if (el.hp.children.length !== max) el.hp.innerHTML = '<i></i>'.repeat(max);
  [...el.hp.children].forEach((c, i) => c.classList.toggle('lost', i >= hp));
}

let lastAim = null;
let bossDir = null;
export function setAim(aim) { lastAim = aim; paintDirs(); }
export function setBossDir(dir) { bossDir = dir; paintDirs(); }
function paintDirs() {
  el.dirs.forEach((i) => {
    i.classList.toggle('aim', i.dataset.d === lastAim);
    i.classList.toggle('boss', i.dataset.d === bossDir);
  });
}

export function msg(text, cls, ms = 700) {
  el.msg.textContent = text;
  el.msg.className = `on ${cls}`;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => el.msg.classList.remove('on'), ms);
}

export function flash() {
  el.flash.classList.remove('on');
  void el.flash.offsetWidth; // 애니메이션 재시작
  el.flash.classList.add('on');
}
