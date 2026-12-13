// 효과음: 파일 없이 WebAudio로 합성. 첫 터치(시작 버튼)에서 unlock() 해야 소리가 난다.
let ctx = null;
let master = null;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function envGain(t, peak, dur) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(master);
  return g;
}

function tone(freq, { type = 'sine', dur = 0.2, vol = 0.4, to = null, delay = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  o.connect(envGain(t, vol, dur));
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise({ dur = 0.1, vol = 0.4, filter = 'highpass', freq = 2000, to = null, delay = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(freq, t);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  src.connect(f).connect(envGain(t, vol, dur));
  src.start(t);
}

// 칼끼리 부딪히는 "캉"
export function clang(perfect) {
  const base = perfect ? [1870, 2490, 3150] : [1320, 1760, 2210];
  for (const f of base) tone(f, { type: 'triangle', dur: perfect ? 0.6 : 0.35, vol: perfect ? 0.3 : 0.22 });
  noise({ dur: 0.05, vol: 0.6, freq: 3000 });
  if (perfect) tone(620, { type: 'square', dur: 0.12, vol: 0.12 });
}
export const glint = () => tone(2600, { dur: 0.06, vol: 0.18 }); // 타격 직전 신호음
export const danger = () => { tone(110, { type: 'triangle', dur: 0.7, vol: 0.5 }); tone(165, { type: 'sine', dur: 0.6, vol: 0.3 }); };
export const swing = () => noise({ dur: 0.14, vol: 0.25, filter: 'bandpass', freq: 600, to: 2400 });
export const slashHit = () => { noise({ dur: 0.09, vol: 0.45, filter: 'bandpass', freq: 1800 }); tone(220, { dur: 0.08, vol: 0.25, to: 120 }); };
export const hit = () => { tone(140, { dur: 0.25, vol: 0.6, to: 45 }); noise({ dur: 0.12, vol: 0.4, filter: 'lowpass', freq: 900 }); };
export const dodge = () => noise({ dur: 0.18, vol: 0.2, filter: 'bandpass', freq: 400, to: 1500 });
export const breakSfx = () => { tone(300, { type: 'sawtooth', dur: 0.4, vol: 0.25, to: 90 }); tone(1500, { type: 'triangle', dur: 0.5, vol: 0.2 }); };
export const deathblow = () => { tone(70, { dur: 0.9, vol: 0.7, to: 35 }); noise({ dur: 0.35, vol: 0.5, filter: 'bandpass', freq: 900, to: 200 }); clang(true); };
export const death = () => { tone(220, { type: 'sawtooth', dur: 1.0, vol: 0.25, to: 55 }); tone(90, { dur: 1.2, vol: 0.5, to: 30, delay: 0.1 }); };
