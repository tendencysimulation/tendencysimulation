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
export type Game = {
  gameId: string;
  date: string;
  team: string;
  home: boolean;
  opponent: string;
  score: number;
  against: number;
  ot: number;
  regulationPossessions: number;
  teamPlays: number;
};
export type Appearance = Game & { line: Line };
export type Player = {
  id: string;
  name: string;
  position: string;
  number: string;
  twoWay: boolean;
  games: Appearance[];
};
export type Team = { code: string; name: string; games: Game[]; players: Player[] };
export type Availability = {
  asOf: string;
  source: string;
  teams: Record<string, Record<string, string>>;
};
export type LineupChoice = { lineup: 'report' | 'healthy' | 'custom'; out: string[] };
export type Matchup = LineupChoice & {
  dataRevision: string;
  availability: Availability | null;
  day: string;
  rosterDate: string;
  rosterSources: string[];
  teams: Team[];
  source: string;
  dataUrl: string;
  lastGameDate: string;
  sampleSize: number;
  rotationDecay: number;
  forecast: {
    scores: number[];
    baselineScores: number[];
    rotationScores: number[];
    pace: number;
    meetings: number;
  };
  validation: {
    n: number;
    start: string;
    end: string;
    mae: number;
    baselineMae: number;
    naiveMae: number;
    marginMae: number;
    baselineMarginMae: number;
    rematches: number;
    rematchMae: number;
    rematchBaselineMae: number;
  };
  version: string;
  tipoff: string;
  venue: string;
  asOf: string;
};
export type Run = { count: number; seed: number } & Partial<LineupChoice>;
export type Batch = Run &
  LineupChoice & {
    dataRevision: string;
    day: string;
    reportTime: string | null;
    home: string;
    away: string;
    teams: { scores: number[]; teamRebounds: number[]; players: PlayerBatch[] }[];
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
  (run.lineup === undefined ||
    run.lineup === 'report' ||
    run.lineup === 'healthy' ||
    (run.lineup === 'custom' &&
      Array.isArray(run.out) &&
      run.out.length <= 40 &&
      run.out.every((id) => typeof id === 'string' && /^\d+$/.test(id)) &&
      new Set(run.out).size === run.out.length));
export function choice(run?: Partial<LineupChoice>): LineupChoice {
  return {
    lineup: run?.lineup ?? 'report',
    out: run?.lineup === 'custom' ? [...(run.out ?? [])].sort() : [],
  };
}
export function lineupKey(run: Partial<LineupChoice>) {
  const { lineup, out } = choice(run);
  return [lineup, ...out].join('/');
}
export const runKey = (r: Run) => [r.seed, r.count, lineupKey(r)].join(':');
export function scenario(m: Partial<LineupChoice>) {
  return m.lineup === 'custom' ? 'Custom lineup' : m.lineup === 'healthy' ? 'Full health' : '';
}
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
export function series(l: PlayerBatch, k: Stat, playedOnly = false) {
  const values = k === 'pra' ? l.pts.map((p, i) => p + l.reb[i] + l.ast[i]) : l[k];
  return playedOnly ? values.filter((_, i) => l.min[i] > 0) : values;
}
// Season PPG uses appearances. Compare it with positive-minute draws, keeping
// scoreless games and distinguishing a missing sample from a true zero.
export function perAppearance(l: PlayerBatch, key: Stat) {
  const values = series(l, key, true);
  return values.length ? mean(values) : null;
}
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
export function sample(player: Player, opponent: string, filter: string) {
  // The player's chronological log follows trades and excludes DNPs at ingest.
  // A confirmed appearance can show zero minutes after source rounding.
  const games = player.games;
  if (filter === 'vs') return games.filter((g) => g.opponent === opponent);
  if (filter === 'home' || filter === 'away') return games.filter((g) => g.home === (filter === 'home'));
  return filter === 'season' ? games : games.slice(-Number(filter));
}
export function usage(games: Appearance[]) {
  // Approximate on-court team plays by each game's fraction of minutes played.
  if (games.some((g) => !(g.teamPlays > 0))) return '—';
  const used = sum(games.map(({ line }) => line.fga + 0.44 * line.fta + line.tov));
  const exposed = sum(games.map((g) => (g.teamPlays * g.line.min) / (48 + 5 * g.ot)));
  return exposed ? pct(used / exposed) : '—';
}
export function shooting(lines: Line[], made: keyof Line, attempts: keyof Line) {
  const total = sum(lines.map((l) => l[attempts]));
  return total ? pct(sum(lines.map((l) => l[made])) / total) : '—';
}
