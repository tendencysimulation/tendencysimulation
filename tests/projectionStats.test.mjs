import assert from 'node:assert/strict';
import test from 'node:test';
import { headToHead, historyValues, projectionValues } from '../web/projectionStats.ts';
import { labels, metric } from '../web/stats.ts';

const zero = Object.fromEntries(
  Object.keys(labels)
    .filter((k) => k !== 'pra')
    .map((k) => [k, 0]),
);
function batch(...lines) {
  return Object.fromEntries(Object.keys(zero).map((k) => [k, lines.map((l) => l[k] ?? 0)]));
}

const first = { ...zero, min: 6, pts: 3, fgm: 1, fga: 1, tpm: 1, tpa: 1, ast: 1, reb: 2, oreb: 1 };
const second = {
  min: 30,
  pts: 10,
  reb: 7,
  oreb: 2,
  ast: 5,
  stl: 2,
  blk: 1,
  tov: 3,
  fgm: 3,
  fga: 9,
  tpm: 1,
  tpa: 4,
  ftm: 3,
  fta: 4,
};
const player = { games: [{ line: { ...zero, min: 0 } }, { line: second }] };

test('projections pool attempts and keep season appearances separate from simulated games', () => {
  const result = projectionValues(player, batch(first, zero, second));
  assert.deepEqual(result, {
    gp: 2,
    ppg: 5,
    min: 18,
    pts: 6.5,
    reb: 4.5,
    ast: 3,
    pra: 14,
    dreb: 3,
    oreb: 1.5,
    stl: 1,
    blk: 0.5,
    tov: 1.5,
    fgm: 2,
    fga: 5,
    tpm: 1,
    tpa: 2.5,
    ftm: 1.5,
    fta: 2,
    'fg%': 40,
    '3p%': 40,
    'ft%': 75,
  });
});

test('filtered history includes confirmed zero-minute appearances and uses its own sample', () => {
  const result = historyValues(player.games);
  assert.equal(result.gp, 2);
  assert.equal(result.ppg, 5);
  assert.equal(result.pts, 5);
  assert.equal(result.min, 15);
  assert.equal(result['fg%'], 100 / 3);
  assert.equal(historyValues(player.games.slice(-1)).ppg, 10);
  const sample = [{ line: first }, { line: second }];
  assert.deepEqual(historyValues(sample), projectionValues({ games: sample }, batch(first, second)));
});

test('zero, no shots, no history and no simulated minutes have different meanings', () => {
  const reserve = projectionValues({ games: [] }, batch({ min: 1, fga: 1 }));
  assert.equal(reserve.gp, 0);
  assert.equal(reserve.ppg, null);
  assert.equal(reserve.pts, 0);
  assert.equal(reserve['fg%'], 0);
  assert.equal(reserve['ft%'], null);
  assert.equal(reserve['3p%'], null);
  const out = projectionValues(player, batch(zero, zero));
  assert.equal(out.ppg, 5);
  assert.equal(out.gp, 2);
  for (const [key, value] of Object.entries(historyValues([]))) {
    assert.equal(value, key === 'gp' ? 0 : null);
    if (key !== 'ppg' && key !== 'gp') assert.equal(out[key], null);
  }
});

test('paired outcomes count ties and compare only common appearances at the same draw index', () => {
  const a = batch(first, zero, second, first, first);
  const b = batch(zero, second, first, second, first);
  assert.deepEqual(headToHead(a, b, 'pts'), { left: 1, tied: 1, right: 1, count: 3 });
  assert.deepEqual(headToHead(a, b, 'tpm'), { left: 0, tied: 3, right: 0, count: 3 });
  assert.deepEqual(headToHead(batch(first), batch(zero), 'pra'), {
    left: 0,
    tied: 0,
    right: 0,
    count: 0,
  });
});

test('all paired metrics use the corresponding stat in each simulation, including PRA', () => {
  const rebounder = { ...first, pts: 0, reb: 13 };
  for (const key of Object.keys(labels)) {
    const difference = metric(first, key) - metric(rebounder, key);
    assert.deepEqual(headToHead(batch(first), batch(rebounder), key), {
      left: Number(difference > 0),
      tied: Number(difference === 0),
      right: Number(difference < 0),
      count: 1,
    });
  }
});

test('inconsistent draw counts cannot produce a head-to-head result', () => {
  assert.throws(() => headToHead(batch(first), batch(second, first), 'pts'), /length/);
  assert.throws(() => headToHead(batch(first), { ...batch(second), ast: [] }, 'pra'), /length/);
});
