'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { adapt, calcVolume, graphRangeFor, periodDates, periodSummary, partTotals } = require('../graphs.js');

const json = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture.json'), 'utf8'));
const state = adapt(json);
// 2026-12-08 は火曜。その週（12/7〜12/13）のフィクスチャの記録は 12/7 の 1 日だけ
const TODAY = '2026-12-08';

test('期間は今週を含む月曜はじまりの週で区切る', () => {
  assert.deepEqual(graphRangeFor(1, TODAY), { weeks: 1, start: '2026-12-07', end: '2026-12-13' });
  assert.deepEqual(graphRangeFor(4, TODAY), { weeks: 4, start: '2026-11-16', end: '2026-12-13' });
});

test('今週だけの要約：自重の記録は総ボリュームに入らず、筋トレ時間は秒から足す', () => {
  const dates = periodDates(state, graphRangeFor(1, TODAY));
  assert.deepEqual(dates, ['2026-12-07']);
  assert.deepEqual(periodSummary(state, dates), { days: 1, workMs: 3720 * 1000, volume: 60 * 10 + 60 * 8 });
});

test('自重の記録は重量が null になり、ボリュームは 0', () => {
  const chinUp = state.workouts['2026-12-07'].exercises.find((r) => r.exercise === 'Chin Up');
  assert.equal(chinUp.bodyweight, true);
  assert.ok(chinUp.sets.every((s) => s.weight === null));
  assert.equal(calcVolume(chinUp), 0);
});

test('部位ごとの集計に有酸素は入らず、自重の部位はセット数だけ数える', () => {
  const range = graphRangeFor(1, TODAY);
  const parts = partTotals(state, periodDates(state, range), range);
  assert.deepEqual(parts.map((p) => [p.name, p.sets, p.volume]), [['胸', 2, 1080], ['背中', 3, 0]]);
  assert.ok(!parts.some((p) => p.name === 'ジョギング'));
});

test('長い期間ほど日が増え、1 年より前の日は入らない', () => {
  const counts = [4, 13, 26, 52].map((w) => periodDates(state, graphRangeFor(w, TODAY)).length);
  for (let i = 1; i < counts.length; i++) assert.ok(counts[i] > counts[i - 1], counts.join(','));
  const year = periodDates(state, graphRangeFor(52, TODAY));
  assert.ok(!year.includes('2025-11-20'));
  assert.ok(year.every((d) => d >= '2025-12-15' && d <= '2026-12-13'));
});

test('有酸素だけの日もトレーニング日数に数える', () => {
  const cardioOnly = Object.keys(state.workouts).filter((d) => !state.workouts[d].exercises.length && state.workouts[d].cardio.length);
  assert.ok(cardioOnly.length > 0);
  const range = graphRangeFor(52, TODAY);
  const dates = periodDates(state, range);
  assert.equal(periodSummary(state, dates).days, dates.length);
  assert.ok(cardioOnly.some((d) => dates.includes(d)));
});

test('部位ごとの週の総ボリュームを足すと部位の総ボリュームになる', () => {
  const range = graphRangeFor(13, TODAY);
  const dates = periodDates(state, range);
  const parts = partTotals(state, dates, range);
  for (const p of parts) {
    assert.equal(p.weekly.length, 13);
    assert.ok(Math.abs(p.weekly.reduce((a, v) => a + v, 0) - p.volume) < 1e-6, p.name);
  }
  const total = parts.reduce((a, p) => a + p.volume, 0);
  assert.ok(Math.abs(total - periodSummary(state, dates).volume) < 1e-6);
});

test('形式が違う kintore.json は受け付けない', () => {
  assert.throws(() => adapt({ version: 2, days: [] }));
  assert.throws(() => adapt({ version: 1 }));
  assert.throws(() => adapt(null));
});

test('自重の記録に重量が入っていても重量として使わない', () => {
  const s = adapt({ version: 1, parts: ['背中'], days: [{ date: '2026-12-07', workoutSeconds: null, records: [{ exercise: 'Chin Up', part: '背中', bodyweight: true, sets: [{ weight: 70, reps: 8 }] }], cardio: [] }] });
  assert.equal(calcVolume(s.workouts['2026-12-07'].exercises[0]), 0);
  assert.equal(s.workouts['2026-12-07'].workoutMs, 0);
});
