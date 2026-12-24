export type GraphicData = {
  type: 'matchup' | 'projection' | 'history' | 'backtest';
  title: string;
  subtitle: string;
  value: string;
  label: string;
  note: string;
  date: string;
  /** Signed home margins, integer projections, or games ordered oldest first. */
  values: number[];
};

const ink = '#171717';
const orange = '#D95D32';
const rule = '#C9C6BE';
const gray = '#5E5C57';
const sans = '"Inter Variable", Inter, Arial, sans-serif';
const mono = '"IBM Plex Mono", Consolas, monospace';

function sample(d: GraphicData) {
  const n = d.values.length.toLocaleString('en-US');
  if (d.type === 'backtest') return n + ' backtested games';
  if (d.type !== 'history') return n + ' simulations';
  return n + (d.values.length === 1 ? ' game' : ' games');
}

export function postText(d: GraphicData): string {
  const subject = d.type === 'matchup' ? d.title : d.title + ' · ' + d.subtitle;
  return [
    subject + ' — ' + d.date,
    d.label + ' · ' + d.value,
    d.note,
    '',
    'TENDENCY · ' + sample(d) + ' · Data via SportsDataverse (CC BY 4.0)',
  ].join('\n');
}

type Tick = { position: number; text: string };

/** For a margin, keep the two sides of zero separate even in a wide bin.
 * Example with width 3: [-6,-4] [-3,-1] [1,3] [4,6]. Final scores never tie.
 */
export function distribution(values: number[], margin: boolean) {
  if (!values.length || values.some((n) => !Number.isInteger(n) || (margin && n === 0))) {
    throw new Error('Expected integer observations and a winner in every final margin.');
  }
  const low = Math.min(...values);
  const high = Math.max(...values);
  const extreme = Math.max(Math.abs(low), Math.abs(high));
  const width = Math.max(1, Math.ceil((margin ? 2 * extreme : high - low + 1) / 32));
  const half = 2 * Math.ceil(extreme / (2 * width));
  const start = Math.floor(low / width) * width;
  const size = margin ? 2 * half : Math.floor((high - start) / width) + 1;
  const counts = Array<number>(size).fill(0);
  for (const v of values) {
    const i = margin ? half + Math.floor((v > 0 ? v - 1 : v) / width) : Math.floor((v - start) / width);
    counts[i]++;
  }
  const ticks: Tick[] = [];
  if (margin) {
    for (const position of [0, 0.25, 0.5, 0.75, 1]) {
      const x = (2 * position - 1) * half * width;
      ticks.push({ position, text: x > 0 ? '+' + x : String(x) });
    }
  } else {
    const steps = Math.min(width === 1 ? 5 : 3, size - 1);
    for (let i = 0; i <= steps; i++) {
      const bin = Math.round((i * (size - 1)) / Math.max(1, steps));
      const left = start + width * bin;
      const text = width === 1 ? String(left) : left + '–' + (left + width - 1);
      ticks.push({ position: (bin + 0.5) / size, text });
    }
  }
  return { counts, ticks };
}

/** Compose at export resolution, independent of the CSS size of the preview. */
export function drawGraphic(canvas: HTMLCanvasElement, d: GraphicData) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas rendering is unavailable.');
  const c = ctx;
  if (!d.values.length || !d.values.every(Number.isFinite)) {
    throw new Error('No complete sample to export.');
  }
  const wide = canvas.width > canvas.height;
  const W = wide ? 1600 : 1200;
  const H = (canvas.height * W) / canvas.width;
  const extra = wide ? 0 : H - 1200;
  const pad = wide ? 72 : 60;
  const right = W - pad;
  const history = d.type === 'history' || d.type === 'backtest';
  const margin = d.type === 'matchup';
  c.save();
  c.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
  const rect = (x: number, y: number, w: number, h: number, color = ink) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  function text(
    str: string,
    x: number,
    y: number,
    size: number,
    max: number,
    weight = 500,
    color = ink,
    align: CanvasTextAlign = 'left',
    tech = false,
  ) {
    c.fillStyle = color;
    c.textAlign = align;
    function setFont(s: number) {
      c.font = weight + ' ' + s + 'px ' + (tech ? mono : sans);
      c.letterSpacing = (tech ? 0 : weight > 700 ? -0.065 * s : -0.035 * s) + 'px';
    }
    setFont(size);
    const measured = c.measureText(str).width;
    if (measured > max) setFont((size * max) / measured);
    c.fillText(str, x, y);
  }

  rect(0, 0, W, H, '#F2F0EB');
  c.save();
  c.transform(1, 0, -0.34, 1, pad + 13, 59);
  for (let i = 0; i < 3; i++) rect(i * 17, 0, 12, 36);
  c.restore();
  text('TENDENCY', pad + 72, 95, 49, 315, 860);
  text(sample(d).toUpperCase(), right, 91, 34, 600, 500, ink, 'right', true);
  rect(pad, 139, W - pad * 2, 3);

  const titleY = (wide ? 317 : 321) + extra * 0.13;
  text(d.title, pad - 6, titleY, 161 + extra * 0.1, W - 2 * pad, 790);
  const split = wide ? 594 : 568;
  const valueY = (wide ? 543 : 555) + extra * 0.31;
  text(d.value, pad - 6, valueY, 180, split - pad - 43, 750);
  const detailX = wide ? pad : split + 40;
  const detailY = wide ? 618 : valueY - 107;
  const detailW = wide ? split - pad - 42 : right - detailX;
  text(d.label, detailX, detailY, 49, detailW, 650);
  // Split on the first separator, keeping the two scores or range and label intact.
  const notes = d.note.replace(/\s+[·/]\s+/, '\n').split('\n');
  notes.forEach((s, i) => text(s, detailX, detailY + 57 + i * 42, 37, detailW, 500, gray));
  if (wide) rect(split, 388, 2, 340, rule);
  else rect(split, valueY - 148, 2, 153, rule);

  const plotX = wide ? split + 56 : pad;
  const plotY = wide ? 415 : 672 + extra * 0.44;
  text(d.subtitle, plotX, plotY, 40, right - plotX, 620);
  const first = { position: 0, text: 'Oldest' };
  const last = { position: 1, text: 'Latest' };
  const series = history
    ? {
        counts: d.values,
        ticks: d.values.length === 1 ? [{ position: 0.5, text: '1 game' }] : [first, last],
      }
    : distribution(d.values, margin);
  const bars = series.counts.map((n) => (history ? n : (100 * n) / d.values.length));
  const peak = Math.max(...bars);
  const top = Math.max(2, Math.ceil(peak / 2) * 2);
  const left = plotX + 96;
  const width = right - left;
  const bottom = H - 222;
  const height = bottom - plotY - 57;
  for (const fraction of [0, 0.5, 1]) {
    const y = bottom - fraction * height;
    const label = top * fraction + (history ? '' : '%');
    text(label, left - 17, y + 10, 30, 79, 400, gray, 'right', true);
    rect(left, y, width, 2, fraction ? rule : ink);
  }
  const step = width / bars.length;
  const barW = Math.min(112, step * 0.83);
  bars.forEach((v, i) => {
    const accent = history ? i === bars.length - 1 : margin ? i >= bars.length / 2 : v === peak;
    const h = (height * v) / top;
    rect(left + (i + 0.5) * step - barW / 2, bottom - h, barW, h, accent ? orange : ink);
  });
  for (const { position, text: label } of series.ticks) {
    const halfWidth = Math.min(label.length * 9, 75);
    const x = Math.max(left + halfWidth, Math.min(right - halfWidth, left + position * width));
    text(label, x, bottom + 48, 30, 150, 400, gray, 'center', true);
  }
  rect(pad, H - 123, W - 2 * pad, 3);
  rect(pad, H - 77, 20, 20, orange);
  text('SPORTSDATAVERSE · CC BY 4.0', pad + 36, H - 56, 30, wide ? 670 : 545, 500, ink, 'left', true);
  text(d.date.toUpperCase(), right, H - 56, 32, 490, 500, ink, 'right', true);
  c.restore();
}
