import test from 'node:test';
import assert from 'node:assert/strict';
import { createDuel, stepDuel, CFG } from '../src/rules/duel.js';
import { classifyAim } from '../src/input.js';

const H = 1 / 60;
const IDLE = { move: { x: 0, y: 0 }, aim: null, guardPressed: false, strikePressed: false };
const RESOLVE = ['parry', 'hit', 'miss'];

function stepUntil(st, pred, max = 60) {
  for (let t = 0; t < max; t += H) {
    const ev = stepDuel(st, IDLE, H);
    const hit = ev.find(pred);
    if (hit) return { hit, ev };
  }
  throw new Error('이벤트 없음');
}

// 다음 베기를 기다렸다가 타격 lead초 전에 guard를 누르고, 판정 결과 이벤트를 돌려준다.
function guardNext(st, { aim, lead = 0.1 } = {}) {
  const { hit: w } = stepUntil(st, (e) => e.type === 'windup');
  const dir = aim === undefined ? w.dir : aim;
  while (st.boss.slash.t < w.windup - lead) stepDuel(st, IDLE, H);
  const out = [...stepDuel(st, { ...IDLE, aim: dir, guardPressed: true }, H)];
  for (let i = 0; i < 120 && !out.some((e) => RESOLVE.includes(e.type)); i++) out.push(...stepDuel(st, { ...IDLE, aim: dir }, H));
  return { dir: w.dir, ev: out };
}

test('방향이 맞고 타이밍이 맞으면 패링 + 자세 증가', () => {
  const st = createDuel();
  const { ev } = guardNext(st);
  assert.ok(ev.some((e) => e.type === 'parry'));
  assert.equal(st.player.hp, CFG.maxHp);
  assert.equal(Math.round(st.boss.posture), CFG.parryPosture);
});

test('방향이 틀리면 맞는다', () => {
  const st = createDuel();
  const { ev } = guardNext(st, { aim: 'left' }); // 첫 베기는 up
  assert.ok(ev.some((e) => e.type === 'wrongdir'));
  assert.equal(st.player.hp, CFG.maxHp - 1);
});

test('너무 일찍 누르면 맞는다', () => {
  const st = createDuel();
  const { ev } = guardNext(st, { lead: 0.5 });
  assert.ok(!ev.some((e) => e.type === 'parry'));
  assert.equal(st.player.hp, CFG.maxHp - 1);
});

test('방어 연타는 쿨다운에 막힌다', () => {
  const st = createDuel();
  let guards = 0;
  for (let i = 0; i < 20; i++) guards += stepDuel(st, { ...IDLE, aim: 'up', guardPressed: true }, H).filter((e) => e.type === 'guard').length;
  assert.equal(guards, 1);
});

test('가만히 있으면 세 대에 죽는다', () => {
  const st = createDuel();
  stepUntil(st, (e) => e.type === 'dead');
  assert.equal(st.phase, 'dead');
  assert.equal(st.player.hp, 0);
});

test('패링 5번 → 자세 붕괴 → 일격으로 승리', () => {
  const st = createDuel();
  let broke = false;
  for (let i = 0; i < 5; i++) {
    const { ev } = guardNext(st);
    assert.ok(ev.some((e) => e.type === 'parry'), `패링 ${i + 1}`);
    broke ||= ev.some((e) => e.type === 'break');
  }
  assert.ok(broke);
  assert.equal(st.boss.mode, 'broken');
  const ev = stepDuel(st, { ...IDLE, strikePressed: true }, H);
  assert.ok(ev.some((e) => e.type === 'win'));
  assert.equal(st.phase, 'won');
});

test('오른쪽 스틱 방향 분류', () => {
  assert.equal(classifyAim(0, -1), 'up');
  assert.equal(classifyAim(-1, 0), 'left');
  assert.equal(classifyAim(1, 0), 'right');
  assert.equal(classifyAim(0, 1), null); // 아래는 없음
  assert.equal(classifyAim(0.2, -0.2), null); // 데드존
});
