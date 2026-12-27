import test from 'node:test';
import assert from 'node:assert/strict';
import { breakdown, grade, implied, outcomes, marketKey } from '../web/markets.ts';
test('joint frequency counts shared draws, with loss before push', () => {
  const result = breakdown([
    [1, 1, 0, -1, 1, 1],
    [1, 1, -1, 1, 0, -1],
  ]);
  assert.deepEqual([result.hits, result.losses, result.pushes], [2, 3, 1]);
  assert.deepEqual(result.soleMiss, [1, 1]);
  assert.deepEqual(result.tied, [1, 1]);
  const paired = breakdown([
    [1, 1, -1, -1],
    [1, 1, -1, -1],
  ]);
  assert.equal(paired.independent, 0.25);
  assert.equal(paired.hits / paired.n, 0.5);
  assert.throws(() => breakdown([[1], [1, 1]]));
});
test('spread sign, totals, combinations, and DNP', () => {
  const m = { teams: [{ players: [{ id: 'x' }] }, {}], out: [] };
  const b = {
    teams: [
      { scores: [100, 104], players: [{ pts: [10, 12], ast: [5, 4], reb: [3, 3], min: [25, 30] }] },
      { scores: [97, 110] },
    ],
  };
  const l = { side: 0, market: 'spread', line: -3 };
  assert.deepEqual(grade(l, outcomes(m, b, l)), [0, -1]);
  const away = { ...l, side: 1, line: 3.5 };
  assert.deepEqual(grade(away, outcomes(m, b, away)), [1, 1]);
  assert.equal(marketKey(l), marketKey({ ...away, market: 'winner' }));
  const total = { ...l, market: 'total', under: true, line: 200 };
  assert.deepEqual(grade(total, outcomes(m, b, total)), [1, -1]);
  const prop = { ...l, player: 'x', market: 'player', stat: 'pra' };
  assert.deepEqual(outcomes(m, b, prop), [18, 19]);
  assert.deepEqual(outcomes(m, b, { ...prop, stat: 'pa' }), [15, 16]);
  assert.equal(outcomes({ ...m, out: ['x'] }, b, prop), null);
});
test('price conversion rejects invalid odds', () => {
  assert.equal(implied('+150', false), 0.4);
  assert.equal(implied('-200', false), 2 / 3);
  assert.equal(implied('2.50', true), 0.4);
  for (const input of ['', '0', '-90', 'NaN', '150.5']) assert.equal(implied(input, false), null);
  assert.equal(implied('1', true), null);
});
