import { useMemo, useState } from 'react';
import { describe, fixed, histogram, mean, pct, type Game } from './stats';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';

function useCursor(size: number) {
  const [active, set] = useState<number | null>(null);
  const pointer = (e: PointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    set(Math.max(0, Math.min(size - 1, Math.floor(((e.clientX - rect.left) / rect.width) * size))));
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') set(null);
    if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      set((i) =>
        Math.min(size - 1, Math.max(0, (i ?? Math.floor(size / 2)) + (e.key === 'ArrowLeft' ? -1 : 1))),
      );
    }
  };
  return {
    i: active === null ? null : Math.min(active, size - 1),
    props: {
      tabIndex: 0,
      onPointerMove: pointer,
      onPointerDown: pointer,
      onPointerLeave: (event: PointerEvent) => {
        if (event.pointerType !== 'touch') set(null);
      },
      onFocus: () => set((i) => i ?? Math.floor(size / 2)),
      onBlur: () => set(null),
      onKeyDown: key,
    },
  };
}
function Cursor({ x, children }: { x: number; children: ReactNode }) {
  return (
    <div className="cursor" style={{ left: x + '%' }}>
      <div aria-live="polite" style={{ transform: 'translateX(-' + x + '%)' }}>
        {children}
      </div>
    </div>
  );
}

function grid(max: number, percent = false) {
  return [0, 1, 2, 3].map((i) => (
    <div className="hline" key={i} style={{ bottom: (i * 100) / 3 + '%' }}>
      <span>
        {+((i * max) / 3).toFixed(1)}
        {percent ? '%' : ''}
      </span>
    </div>
  ));
}

// Gaussian kernel with Scott's bandwidth. y is percent per point.
function density(samples: number[][]) {
  const flat = samples.flat();
  const start = 10 * Math.floor((Math.min(...flat) - 3) / 10);
  const end = 10 * Math.ceil((Math.max(...flat) + 3) / 10);
  const curves = samples.map((column) => {
    const bandwidth = Math.max(1, describe(column).sd * column.length ** -0.2);
    const bins = histogram([column], 1);
    return Array.from({ length: (end - start) * 2 + 1 }, (_, i) => {
      const x = i / 2 + start;
      const y = bins.reduce(
        (a, b) => a + b.counts[0] * Math.exp(-0.5 * ((x - b.low) / bandwidth) ** 2),
        0,
      );
      return (100 * y) / (column.length * bandwidth * Math.sqrt(2 * Math.PI));
    });
  });
  const max = Math.ceil(Math.max(...curves.flat()) / 0.6) * 0.6;
  return { curves, start, end, max };
}

export function ScoreChart({ samples, names }: { samples: number[][]; names: string[] }) {
  const { curves, start, end, max } = useMemo(() => density(samples), [samples]);
  const { i, props } = useCursor(end - start + 1);
  const ticks = Array.from({ length: (end - start) / 10 + 1 }, (_, i) => start + i * 10);
  return (
    <div className="chart-wrap">
      <div
        className="plot"
        {...props}
        aria-label="Smoothed score frequency, percent per point. Use arrow keys to inspect scores."
      >
        {grid(max, true)}
        <svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            {['#d95d32', '#191918'].map((c, k) => (
              <pattern key={k} id={'fill' + k} width="7" height="7" patternUnits="userSpaceOnUse">
                <path
                  d={k === 0 ? 'M-1 1L1 -1M0 7L7 0M6 8L8 6' : 'M-1 6L1 8M0 0L7 7M6 -1L8 1'}
                  stroke={c}
                  opacity=".25"
                  strokeWidth="1"
                />
              </pattern>
            ))}
          </defs>
          {[1, 0].map((k) => {
            const path = curves[k]
              .map(
                (v, j) =>
                  (j === 0 ? 'M' : 'L') +
                  ((j * 1000) / (curves[k].length - 1)).toFixed(2) +
                  ' ' +
                  (200 - (200 * v) / max).toFixed(2),
              )
              .join(' ');
            const color = k === 0 ? 'var(--accent)' : 'var(--ink)';
            return (
              <g key={k}>
                <path d={path + 'L1000 200H0Z'} fill={color} opacity=".055" />
                <path d={path + 'L1000 200H0Z'} fill={'url(#fill' + k + ')'} />
                <path
                  d={path}
                  fill="none"
                  stroke={color}
                  vectorEffect="non-scaling-stroke"
                  strokeWidth="2.3"
                />
              </g>
            );
          })}
        </svg>
        {ticks.map((v, j) => (
          <span
            key={v}
            className={'axis ' + (j % 2 ? 'minor' : '')}
            style={{ left: (100 * (v - start)) / (end - start) + '%' }}
          >
            {v}
          </span>
        ))}
        {i !== null && (
          <Cursor x={(100 * i) / (end - start)}>
            <b>{start + i} PTS</b>
            {names.map((n, j) => (
              <span key={n}>
                {n} {curves[j][i * 2].toFixed(2)}%
              </span>
            ))}
          </Cursor>
        )}
      </div>
    </div>
  );
}
export const binWidth = (values: number[]) =>
  Math.max(1, Math.ceil((Math.max(...values) - Math.min(...values) + 1) / 28));
export function Bars({
  values,
  games,
  threshold,
  label: unit,
}: {
  values: number[];
  games?: Game[];
  threshold?: number;
  label?: string;
}) {
  const avg = mean(values);
  const bins = games
    ? games.map((_, i) => ({ low: values[i], high: values[i], counts: [values[i]] }))
    : histogram([values], binWidth(values));
  const heights = bins.map((b) => (games ? b.counts[0] : (100 * b.counts[0]) / values.length));
  const gridTop = Math.max(3, 3 * Math.ceil(Math.max(...heights) / 3));
  const max = games ? gridTop : Math.min(100, gridTop);
  const { i, props } = useCursor(bins.length);
  const skip = Math.max(1, Math.ceil(bins.length / 6));
  const label = (j: number) => (games ? games[j].date.slice(5).replace('-', '/') : bins[j].low);
  return (
    <div className="chart-wrap">
      <div
        className="plot bars"
        {...props}
        aria-label={
          games
            ? 'Game log, oldest first. Use arrow keys for detail.'
            : 'Simulation histogram, percent of games. Use arrow keys for detail.'
        }
      >
        {grid(max, !games)}
        {heights.map((h, j) => {
          const { low, high, counts } = bins[j];
          const cut = threshold ?? avg;
          // Color only the observed portion above the cut when a bin straddles it.
          const share =
            low >= cut
              ? 1
              : high < cut || !counts[0]
                ? 0
                : values.filter((v) => v >= cut && v <= high).length / counts[0];
          return (
            <div
              key={j}
              className={'bar ' + (i === j ? 'hover' : '')}
              style={{ height: (100 * h) / max + '%', background: 'var(--ink)' }}
            >
              <div style={{ height: share * 100 + '%', background: 'var(--accent)' }} />
            </div>
          );
        })}
        {games && (
          <div className="average" style={{ bottom: (avg / max) * 100 + '%' }}>
            <span>AVG {fixed(avg)}</span>
          </div>
        )}
        {bins.map(
          (_, j) =>
            j % skip === 0 && (
              <span className="axis" key={j} style={{ left: (100 * (j + 0.5)) / bins.length + '%' }}>
                {label(j)}
              </span>
            ),
        )}
        {i !== null && (
          <Cursor x={(100 * (i + 0.5)) / bins.length}>
            {games ? (
              <>
                <b>
                  {label(i)} {games[i].team} {games[i].home ? 'vs' : '@'} {games[i].opponent}
                </b>
                {values[i]} {unit}
              </>
            ) : (
              <>
                <b>
                  {bins[i].low}
                  {bins[i].high !== bins[i].low ? '–' + bins[i].high : ''} {unit}
                </b>
                {bins[i].counts[0]} {bins[i].counts[0] === 1 ? 'game' : 'games'} ·{' '}
                {pct(heights[i] / 100)}
              </>
            )}
          </Cursor>
        )}
      </div>
    </div>
  );
}
