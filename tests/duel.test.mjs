import test from 'node:test';
import assert from 'node:assert/strict';
import { createDuel, stepDuel, CFG } from '../src/rules/duel.js';

const H = 1 / 60;
const IDLE = { move: { x: 0, y: 0 }, aim: null, guardPressed: false, attackPressed: false };
const RESOLVE = ['parry', 'hit', 'miss', 'dodge'];

function stepUntil(st, pred, input = IDLE, max = 60) {
  for (let t = 0; t < max; t += H) {
    const ev = stepDuel(st, input, H);
    const hit = ev.find(pred);
    if (hit) return { hit, ev };
  }
  throw new Error('이벤트 없음');
}
const run = (st, sec, input = IDLE) => { const out = []; for (let t = 0; t < sec; t += H) out.push(...stepDuel(st, input, H)); return out; };

// 다음 공격을 기다렸다가 타격 lead초 전에 방어를 누르고, 판정 결과 이벤트를 돌려준다.
function guardNext(st, { aim, lead = 0.2 } = {}) {
  const { hit: w } = stepUntil(st, (e) => e.type === 'windup');
  const dir = aim === undefined ? w.dir : aim;
  while (st.boss.slash.t < w.windup - lead - 1e-9) stepDuel(st, IDLE, H);
  const out = [...stepDuel(st, { ...IDLE, aim: dir, guardPressed: true }, H)];
  for (let i = 0; i < 120 && !out.some((e) => RESOLVE.includes(e.type)); i++) out.push(...stepDuel(st, IDLE, H));
  return { w, ev: out };
}
const has = (ev, type) => ev.some((e) => e.type === type);

test('방향과 타이밍이 맞으면 패링 + 자세 증가', () => {
  const st = createDuel();
  const { ev } = guardNext(st);
  const pr = ev.find((e) => e.type === 'parry');
  assert.ok(pr && !pr.perfect);
  assert.equal(Math.round(st.boss.posture), CFG.parryPosture);
  assert.equal(st.player.hp, CFG.maxHp);
});

test('완벽 패링이면 자세가 더 오르고 보스가 경직된다', () => {
  const st = createDuel();
  const { ev } = guardNext(st, { lead: 0.02 });
  assert.ok(ev.find((e) => e.type === 'parry').perfect);
  assert.ok(has(ev, 'stagger'));
  assert.equal(st.boss.mode, 'stagger');
  assert.equal(Math.round(st.boss.posture), CFG.perfectPosture);
});

test('경직 중 공격은 반격 보너스', () => {
  const st = createDuel();
  guardNext(st, { lead: 0.02 });
  const before = st.boss.posture;
  const ev = run(st, 0.2, { ...IDLE, attackPressed: true });
  assert.ok(ev.find((e) => e.type === 'attackhit')?.opening);
  assert.equal(Math.round(st.boss.posture - before), CFG.openingPosture);
});

test('방향이 틀리면 맞고 뒤로 밀린다', () => {
  const st = createDuel();
  const { ev } = guardNext(st, { aim: 'left' }); // 첫 베기는 up
  assert.ok(has(ev, 'wrongdir'));
  assert.equal(st.player.hp, CFG.maxHp - 1);
  assert.ok(Math.hypot(st.player.x - st.boss.x, st.player.z - st.boss.z) > CFG.bossKeep + 0.5);
});

test('너무 일찍 누르면 맞는다', () => {
  const st = createDuel();
  guardNext(st, { lead: 0.5 });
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

test('하단 휘두르기: 막을 수 없고 뒤로 물러나면 피한다', () => {
  const a = createDuel();
  a.boss.patIdx = 2; // [SWEEP]
  const r1 = guardNext(a, { aim: 'up' });
  assert.equal(r1.w.kind, 'sweep');
  assert.ok(has(r1.ev, 'hit'));

  const b = createDuel();
  b.boss.patIdx = 2;
  stepUntil(b, (e) => e.type === 'windup');
  const ev = [];
  for (let i = 0; i < 120 && !ev.some((e) => RESOLVE.includes(e.type)); i++) ev.push(...stepDuel(b, { ...IDLE, move: { x: 0, y: -1 } }, H));
  assert.ok(has(ev, 'dodge'));
  assert.equal(b.player.hp, CFG.maxHp);
});

test('찌르기: 방향 고정 후 옆으로 움직이면 피한다', () => {
  const mk = () => { const st = createDuel(); st.boss.patIdx = 4; guardNext(st); return st; }; // up 패링 후 찌르기
  const a = mk();
  const w = stepUntil(a, (e) => e.type === 'windup');
  assert.equal(w.hit.kind, 'thrust');
  const ev = run(a, 1.2);
  assert.ok(has(ev, 'hit'));

  const b = mk();
  stepUntil(b, (e) => e.type === 'thrustlock');
  const ev2 = [];
  for (let i = 0; i < 120 && !ev2.some((e) => RESOLVE.includes(e.type)); i++) ev2.push(...stepDuel(b, { ...IDLE, move: { x: 1, y: 0 } }, H));
  assert.ok(has(ev2, 'dodge'));
});

test('쉬는 보스를 계속 때리면 튕겨내고 반격한다', () => {
  const st = createDuel();
  st.boss.timer = 99;
  run(st, 1.6, { ...IDLE, move: { x: 0, y: 1 } }); // 다가가기
  const ev = [];
  for (let i = 0; i < 3; i++) ev.push(...run(st, CFG.attackTime + 0.05, { ...IDLE, attackPressed: true }));
  assert.equal(ev.filter((e) => e.type === 'attackhit').length, 2);
  assert.ok(has(ev, 'deflect'));
  assert.equal(st.boss.slash?.counter, true);
});

test('자세 붕괴 후 일격 2번: 2막을 거쳐 승리', () => {
  const st = createDuel();
  st.boss.timer = 99;
  run(st, 1.6, { ...IDLE, move: { x: 0, y: 1 } });
  const breakAndKill = () => {
    st.boss.posture = 99;
    stepDuel(st, { ...IDLE, attackPressed: true }, H);
    run(st, CFG.attackTime + 0.05); // 공격 동작이 끝날 때까지
    assert.equal(st.boss.mode, 'broken');
    return stepDuel(st, { ...IDLE, attackPressed: true }, H);
  };
  const ev1 = breakAndKill();
  assert.ok(has(ev1, 'deathblow') && has(ev1, 'phase2'));
  assert.equal(st.boss.stage, 2);
  stepUntil(st, (e) => e.type === 'rise');
  st.boss.timer = 99;
  const ev2 = breakAndKill();
  assert.ok(has(ev2, 'win'));
  assert.equal(st.phase, 'won');
});
