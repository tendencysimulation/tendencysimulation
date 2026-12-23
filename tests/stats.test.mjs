import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compare,
  describe,
  histogram,
  matchupSummary,
  metric,
  record,
  sample,
  series,
  shooting,
  sum,
  usage,
  valid,
} from '../web/stats.ts';

test('the run form accepts only supported counts and unsigned 32-bit seeds', () => {
  for (const count of [100, 1000, 10000]) {
    for (const seed of [0, 1, 4294967295]) assert.ok(valid({ count, seed }));
  }
  for (const count of [0, -100, 1, 500, 10001, '100']) {
    assert.equal(valid({ count, seed: 1 }), false);
  }
  for (const seed of [-1, 1.5, NaN, Infinity, 4294967296, '7']) {
    assert.equal(valid({ count: 1000, seed }), false);
  }
});

test('team margins and win frequency use the paired final scores of each game', () => {
  const teams = [{ scores: [105, 107, 115, 113] }, { scores: [102, 108, 105, 109] }];
  assert.deepEqual(matchupSummary({ teams, count: 4 }), {
    margin: [3, -1, 10, 4],
    wins: 3,
    rate: 0.75,
    scores: [110, 106],
  });
});

test('a player’s PRA distribution combines stats within each simulation', () => {
  const player = { pts: [22, 10, 28], reb: [5, 8, 3], ast: [2, 11, 7] };
  assert.deepEqual(series(player, 'pra'), [29, 29, 38]);
  assert.deepEqual(series(player, 'reb'), [5, 8, 3]);
  const line = { pts: 10, reb: 8, ast: 11 };
  assert.equal(metric(line, 'pra'), 29);
  assert.equal(metric(line, 'ast'), 11);
});

test('summaries use interpolated percentiles and population SD without reordering games', () => {
  const data = Object.freeze([30, 0, 10, 20]);
  const stats = describe(data);
  assert.equal(stats.average, 15);
  assert.equal(stats.median, 15);
  assert.ok(Math.abs(stats.low - 3) < 1e-12);
  assert.ok(Math.abs(stats.high - 27) < 1e-12);
  assert.equal(stats.sd, Math.sqrt(125));
  assert.deepEqual(describe([12]), { average: 12, median: 12, low: 12, high: 12, sd: 0 });
});

test('threshold counts include ties separately and support fractional cutoffs', () => {
  const data = [9, 9, 7, 11, 10];
  assert.deepEqual(compare(data, 9), { below: 1, equal: 2, above: 2 });
  assert.deepEqual(compare(data, 9.5), { below: 3, equal: 0, above: 2 });
  assert.deepEqual(compare(data, 12), { below: 5, equal: 0, above: 0 });
});

test('histograms align integer ranges across teams and retain empty bins', () => {
  const data = [
    [-6, -5, -1, 0, 10],
    [4, 0, 14],
  ];
  assert.deepEqual(histogram(data, 5), [
    { low: -10, high: -6, counts: [1, 0] },
    { low: -5, high: -1, counts: [2, 0] },
    { low: 0, high: 4, counts: [1, 2] },
    { low: 5, high: 9, counts: [0, 0] },
    { low: 10, high: 14, counts: [1, 1] },
  ]);
  const large = Array.from({ length: 10000 }, (_, i) => i % 31);
  const bins = histogram([large, large], 1);
  for (const team of [0, 1]) assert.equal(sum(bins.map((b) => b.counts[team])), 10000);
});

test('history filters keep chronological order and select the correct population', () => {
  const team = {
    games: Array.from({ length: 24 }, (_, i) => ({
      id: i,
      opponent: i % 6 === 0 ? 'GSW' : 'DAL',
      home: i % 2 === 1,
      score: i < 14 ? 110 : 95,
      against: 100,
    })),
  };
  assert.equal(record(team), '14–10');
  for (const n of [5, 10, 20]) {
    assert.deepEqual(sample(team, 'GSW', String(n)), team.games.slice(24 - n));
  }
  assert.deepEqual(sample(team, 'GSW', 'season'), team.games);
  assert.deepEqual(
    sample(team, 'GSW', 'vs').map((g) => g.id),
    [0, 6, 12, 18],
  );
  assert.deepEqual(sample(team, 'BOS', 'vs'), []);
  assert.deepEqual(
    sample(team, 'GSW', 'home'),
    team.games.filter((g) => g.home),
  );
  assert.deepEqual(
    sample(team, 'GSW', 'away'),
    team.games.filter((g) => !g.home),
  );
});

test('shooting percentages pool attempts and distinguish missing attempts from misses', () => {
  const lines = [
    { fgm: 1, fga: 1 },
    { fgm: 3, fga: 9 },
  ];
  assert.equal(shooting(lines, 'fgm', 'fga'), '40.0%');
  assert.equal(shooting([{ tpm: 0, tpa: 2 }], 'tpm', 'tpa'), '0.0%');
  assert.equal(shooting([{ ftm: 0, fta: 0 }], 'ftm', 'fta'), '—');
});

test('usage weights team opportunities by playing time including overtime', () => {
  const games = [
    {
      ot: 0,
      lines: [
        { min: 24, fga: 12, fta: 4, tov: 1 },
        { fga: 78, fta: 6, tov: 4 },
      ],
    },
    {
      ot: 1,
      lines: [
        { min: 53, fga: 8, fta: 4, tov: 2 },
        { fga: 85, fta: 10, tov: 8 },
      ],
    },
  ];
  // 27 plays used out of 50 regulation and 110 overtime-game opportunities.
  assert.equal(usage(games, 0), '16.9%');
  assert.equal(usage([], 0), '—');
});
