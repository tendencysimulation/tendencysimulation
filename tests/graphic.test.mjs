import assert from 'node:assert/strict';
import test from 'node:test';
import { distribution, postText } from '../web/graphic.ts';

const sum = (values) => values.reduce((a, b) => a + b, 0);

test('margin histogram separates the two winners, including one-point and boundary games', () => {
  const margins = [-48, -47, -4, -3, -1, 1, 3, 4, 48];
  const { counts, ticks } = distribution(margins, true);
  assert.equal(counts.length, 32);
  assert.deepEqual(counts.slice(14, 18), [1, 2, 2, 1]);
  assert.equal(sum(counts.slice(0, 16)), 5);
  assert.equal(sum(counts.slice(16)), 4);
  assert.deepEqual(
    ticks.map((t) => t.text),
    ['-48', '-24', '0', '+24', '+48'],
  );
  assert.throws(() => distribution([0], true));
});

test('player distribution retains all outcomes and labels a constant sample once', () => {
  const { counts, ticks } = distribution(Array(100).fill(0), false);
  assert.deepEqual(counts, [100]);
  assert.deepEqual(ticks, [{ position: 0.5, text: '0' }]);
  const sample = Array.from({ length: 10_000 }, (_, i) => 5 + (i % 60));
  assert.equal(sum(distribution(sample, false).counts), sample.length);
});

test('share copy carries the simulation disclosure, metric and sample size', () => {
  const d = {
    type: 'projection',
    title: 'Luka Dončić',
    subtitle: 'Points per game',
    label: 'Mean points',
    note: '10th–90th percentile · 14–36 PTS',
    value: '26.5',
    date: 'Feb 28, 2026',
    values: Array(1000).fill(25),
  };
  const result = postText(d);
  for (const field of [
    d.title,
    d.subtitle,
    d.date,
    d.value,
    d.note,
    '1,000 simulations',
    'Synthetic data',
  ]) {
    assert.ok(result.includes(field));
  }
  assert.ok(result.length <= 280);
  const single = postText({ ...d, type: 'history', values: [25] });
  assert.match(single, /1 demo game · Synthetic data/);
  assert.doesNotMatch(single, /simulations/);
});
