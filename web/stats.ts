export const labels = {
  pts: 'Points',
  reb: 'Rebounds',
  ast: 'Assists',
  pra: 'Pts + Reb + Ast',
  tpm: 'Threes made',
  stl: 'Steals',
  blk: 'Blocks',
  tov: 'Turnovers',
  min: 'Minutes',
  fga: 'Field goal attempts',
  fta: 'Free throw attempts',
  tpa: 'Three-point attempts',
  fgm: 'Field goals made',
  ftm: 'Free throws made',
  oreb: 'Offensive rebounds',
};
export type Stat = keyof typeof labels;
export type Line = Record<Exclude<Stat, 'pra'>, number>;
export type PlayerBatch = { [K in keyof Line]: number[] };
export type Player = { id: string; name: string; position: string; number: string; twoWay: boolean };
export type Game = {
  date: string;
  home: boolean;
  opponent: string;
  score: number;
  against: number;
  ot: number;
  lines: Line[];
  regulationPossessions: number;
  possessions: number;
};
export type Team = { code: string; name: string; games: Game[]; players: Player[] };
export type Matchup = {
  rosterDate: string;
  rosterSources: string[];
  teams: Team[];
  source: string;
  version: string;
  tipoff: string;
  venue: string;
  asOf: string;
};
export type Run = { count: number; seed: number; legacy?: boolean };
export type Batch = Run & {
  home: string;
  away: string;
  teams: { scores: number[]; players: PlayerBatch[] }[];
  ot: number[];
  possessions: number[];
  version: string;
};
export const counts = [100, 1000, 10000];
export const valid = (run: Run) =>
  counts.includes(run.count) &&
  Number.isInteger(run.seed) &&
  run.seed >= 0 &&
  run.seed <= 4294967295 &&
  (run.legacy === undefined || typeof run.legacy === 'boolean');
export const comma = (n: number) => n.toLocaleString('en-US');
export const fixed = (n: number) => n.toFixed(1);
export const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
export const mean = (a: number[]) => sum(a) / a.length;
export const pct = (x: number) => fixed(100 * x) + '%';
// At a rounding tie, round one side and give the other the remaining tenths.
export function winPercentages(rate: number) {
  const home = fixed(100 * rate);
  return [home + '%', fixed(100 - Number(home)) + '%'];
}
export const abbr = (k: Stat) => (k === 'tpm' ? '3PM' : k === 'tpa' ? '3PA' : k.toUpperCase());
export const metric = (l: Line, k: Stat) => (k === 'pra' ? l.pts + l.reb + l.ast : l[k]);
export const series = (l: PlayerBatch, k: Stat) =>
  k === 'pra' ? l.pts.map((p, i) => p + l.reb[i] + l.ast[i]) : l[k];
export const record = (team: Team) => {
  const w = team.games.filter((g) => g.score > g.against).length;
  return w + '–' + (team.games.length - w);
};
export function matchupSummary(batch: Batch) {
  const [a, b] = batch.teams;
  const margin = a.scores.map((s, i) => s - b.scores[i]);
  const wins = margin.filter((m) => m > 0).length;
  return { margin, wins, rate: wins / batch.count, scores: [mean(a.scores), mean(b.scores)] };
}
export function describe(data: number[]) {
  const sorted = [...data].sort((a, b) => a - b);
  const average = mean(data);
  const quantile = (q: number) => {
    const x = q * (data.length - 1);
    const lo = sorted[Math.floor(x)],
      hi = sorted[Math.ceil(x)];
    return lo + (hi - lo) * (x - Math.floor(x));
  };
  return {
    average,
    median: quantile(0.5),
    low: quantile(0.1),
    high: quantile(0.9),
    sd: Math.sqrt(mean(data.map((v) => (v - average) ** 2))),
  };
}
export function compare(data: number[], threshold: number) {
  const below = data.filter((v) => v < threshold).length;
  const above = data.filter((v) => v > threshold).length;
  return { below, equal: data.length - below - above, above };
}
export function histogram(columns: number[][], width: number) {
  const start = Math.floor(Math.min(...columns.flat()) / width) * width;
  const n = Math.floor((Math.max(...columns.flat()) - start) / width) + 1;
  const bins = Array.from({ length: n }, (_, i) => ({
    low: start + i * width,
    high: start + (i + 1) * width - 1,
    counts: columns.map(() => 0),
  }));
  columns.forEach((values, col) =>
    values.forEach((value) => {
      bins[Math.floor((value - start) / width)].counts[col]++;
    }),
  );
  return bins;
}
export function sample(team: Team, opponent: string, filter: string) {
  if (filter === 'vs') return team.games.filter((g) => g.opponent === opponent);
  if (filter === 'home' || filter === 'away')
    return team.games.filter((g) => g.home === (filter === 'home'));
  return team.games.slice(-Number(filter));
}
export function usage(games: Game[], player: number) {
  // All free throw trips in this model have exactly two attempts.
  const plays = (l: Line) => l.fga + l.fta / 2 + l.tov;
  const used = sum(games.map((g) => plays(g.lines[player])));
  const exposed = sum(
    games.map((g) => (sum(g.lines.map(plays)) * g.lines[player].min) / (48 + 5 * g.ot)),
  );
  return exposed ? pct(used / exposed) : '—';
}
export function shooting(lines: Line[], made: keyof Line, attempts: keyof Line) {
  const total = sum(lines.map((l) => l[attempts]));
  return total ? pct(sum(lines.map((l) => l[made])) / total) : '—';
}
