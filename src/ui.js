// HTML 오버레이: 메뉴 + HUD + 조작 버튼 표시

const $ = (s) => document.querySelector(s);
const el = {
  menu: $('#menu'), hud: $('#hud'), controls: $('#controls'), warn: $('#touch-warn'), start: $('#start'),
  posture: $('#posture-fill'), lives: $('#boss-lives'), hp: $('#hp'), tries: $('#tries'), streak: $('#streak'),
  dirBtns: [...document.querySelectorAll('.dirbtn')], attack: $('#attack-btn'),
  danger: $('#danger'), dangerText: $('#danger small'), msg: $('#msg'), flash: $('#flash'), white: $('#white'),
};
let msgTimer = 0;

export function bind({ onStart, onMenu, onLandscape, touch }) {
  el.start.addEventListener('click', onStart);
  $('#open-menu').addEventListener('click', onMenu);
  $('#rotate-btn').addEventListener('click', onLandscape);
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
  el.attack.classList.toggle('finisher', full);
  el.attack.textContent = full ? '일격' : '공격';
}

export function setLives(n, max) {
  if (el.lives.children.length !== max) el.lives.innerHTML = '<i></i>'.repeat(max);
  [...el.lives.children].forEach((c, i) => c.classList.toggle('lost', i >= n));
}

export function setHp(hp, max) {
  if (el.hp.children.length !== max) el.hp.innerHTML = '<i></i>'.repeat(max);
  [...el.hp.children].forEach((c, i) => c.classList.toggle('lost', i >= hp));
}

export function setTries(n) { el.tries.textContent = `도전 ${n}`; }
export function setStreak(n) {
  el.streak.textContent = n >= 2 ? `연속 패링 ${n}` : '';
}

// 방향 버튼 표시: aim = 내 조준(파랑), cue = 보스 공격 방향 + 타이밍 링(1 = 타격 순간)
export function setButtons(aim, cueDir, progress) {
  for (const b of el.dirBtns) {
    const d = b.dataset.d;
    b.classList.toggle('aim', d === aim);
    const on = d === cueDir && progress !== null;
    b.classList.toggle('boss', on);
    const ring = b.firstElementChild;
    ring.style.opacity = on ? '1' : '0';
    if (on) {
      ring.style.transform = `scale(${1 + (1 - progress) * 1.8})`;
      ring.classList.toggle('hot', progress > 0.82);
    }
  }
}

export function setDanger(kind, hint) {
  el.danger.hidden = !kind;
  if (kind) el.dangerText.textContent = hint ? (kind === 'sweep' ? '뒤로 물러나기!' : '옆으로 피하기!') : '';
}

export function msg(text, cls, ms = 700) {
  el.msg.textContent = text;
  el.msg.className = `on ${cls}`;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => el.msg.classList.remove('on'), ms);
}

const replay = (node) => { node.classList.remove('on'); void node.offsetWidth; node.classList.add('on'); };
export const flash = () => replay(el.flash);
export const flashWhite = () => replay(el.white);
export function setDead(on) { document.body.classList.toggle('dead', on); }
