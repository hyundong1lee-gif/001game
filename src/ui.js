// HTML 오버레이: 메뉴 + HUD + 조작 버튼 표시

const $ = (s) => document.querySelector(s);
const el = {
  menu: $('#menu'), hud: $('#hud'), controls: $('#controls'), warn: $('#touch-warn'), start: $('#start'),
  posture: $('#posture-fill'), hp: $('#hp'), dirBtns: [...document.querySelectorAll('.dirbtn')],
  strike: $('#strike-btn'), msg: $('#msg'), flash: $('#flash'),
};
let msgTimer = 0;

export function bind({ onStart, onMenu, touch }) {
  el.start.addEventListener('click', onStart);
  $('#open-menu').addEventListener('click', onMenu);
  $('#fs').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  });
  el.warn.hidden = touch;
  el.start.disabled = !touch;
}

export function showMenu(on) {
  el.menu.hidden = !on;
  el.hud.hidden = on;
  el.controls.hidden = on;
}

export function setPosture(v, full) {
  el.posture.style.width = `${Math.min(100, v)}%`;
  el.posture.classList.toggle('full', full);
  el.strike.hidden = !full; // 일격 버튼은 보스가 무너졌을 때만
}

export function setHp(hp, max) {
  if (el.hp.children.length !== max) el.hp.innerHTML = '<i></i>'.repeat(max);
  [...el.hp.children].forEach((c, i) => c.classList.toggle('lost', i >= hp));
}

let aimDir = null;
let bossDir = null;
export function setAim(d) { aimDir = d; paint(); }
export function setBossDir(d) { bossDir = d; paint(); }
function paint() {
  el.dirBtns.forEach((b) => {
    b.classList.toggle('aim', b.dataset.d === aimDir);
    b.classList.toggle('boss', b.dataset.d === bossDir);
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
  void el.flash.offsetWidth;
  el.flash.classList.add('on');
}
