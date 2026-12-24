import assert from 'node:assert/strict';
import test from 'node:test';
import { labels, winPercentages } from '../web/stats.ts';
import { readGames, pacing } from '../web/simulation.ts';

const run = { seed: 7, count: 4 };
const match = {
  version: '2026-12-23.2',
  teams: ['BOS', 'POR'].map((code) => ({ code, players: [{}] })),
};
function group(home, away) {
  const teams = [home, away].map((scores) => {
    const player = Object.fromEntries(
      Object.keys(labels)
        .filter((k) => k !== 'pra')
        .map((k) => [k, [0, 0]]),
    );
    return {
      scores,
      teamRebounds: [3, 2],
      players: [{ ...player, min: [34, 35], pts: scores, ast: [1, 2], reb: [3, 5] }],
    };
  });
  return {
    seed: 7,
    count: 2,
    version: '2026-12-23.2',
    home: 'BOS',
    away: 'POR',
    teams,
    ot: [0, 0],
    possessions: [98, 104],
  };
}
const first = group([105, 103], [96, 99]);
const second = group([112, 101], [116, 100]);
const line = (part) => JSON.stringify(part) + '\n';

test('fragmented network reads preserve game order and snapshots use only the draws so far', async () => {
  const payload = line(first) + line(second);
  const stream = new ReadableStream({
    start(controller) {
      for (const part of [payload.slice(0, 22), payload.slice(22, -10), payload.slice(-10)])
        controller.enqueue(new TextEncoder().encode(part));
      controller.close();
    },
  });
  const frames = [];
  const batch = await readGames(new Response(stream), run, match, async (frame) => frames.push(frame));
  assert.deepEqual(
    frames.map((f) => f.completed),
    [2, 4],
  );
  assert.deepEqual(
    frames.map((f) => f.rate),
    [1, 0.75],
  );
  assert.deepEqual(
    frames.map((f) => f.scores),
    [
      [104, 97.5],
      [105.25, 102.75],
    ],
  );
  assert.deepEqual(frames[0].players[0][0], [104, 4, 1.5]);
  assert.deepEqual(frames[1].players[1][0], [102.75, 4, 1.5]);
  assert.equal(batch.count, 4);
  assert.deepEqual(batch.teams[0].players[0].pts, [105, 103, 112, 101]);
  assert.deepEqual(batch.possessions, [98, 104, 98, 104]);
});

test('short, malformed, mismatched and extra streams cannot become saved simulations', async () => {
  for (const data of [
    line(first),
    line(first) + line(second).slice(0, -4),
    line(first) + line({ ...second, seed: 6 }),
    line(first) + line({ ...second, version: '2026-12-23.1' }),
    line(first) + line({ ...second, ot: [] }),
    line(first) + line({ ...second, day: '2026-12-24' }),
    line(first) + line({ ...second, reportTime: 'stale' }),
    line(first) + line({ ...second, dataRevision: 'stale' }),
    line(first) + line(second) + line(first),
  ]) {
    await assert.rejects(readGames(new Response(data), run, match, async () => {}));
  }
});

test('stalled streams and skipped animations play no catch-up frames', async () => {
  const skip = new AbortController();
  const draw = () => assert.fail('unexpected frame');
  await pacing(performance.now() - 11000, { count: 10000 }, skip.signal, draw)({ completed: 10000 });
  skip.abort();
  await pacing(performance.now(), { count: 10000 }, skip.signal, draw)({ completed: 5000 });
});

test('displayed win frequencies agree even at rounding ties', () => {
  for (let n = 0; n <= 10000; n++) {
    const [a, b] = winPercentages(n / 10000).map(parseFloat);
    assert.ok(Math.abs(a + b - 100) < 1e-8);
    assert.ok(Math.abs(a - n / 100) < 0.050001);
  }
});
