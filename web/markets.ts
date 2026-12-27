import { labels, series, type Batch, type Matchup, type Stat } from './stats.ts';

export const props = {
  pts: labels.pts,
  reb: labels.reb,
  ast: labels.ast,
  tpm: labels.tpm,
  pra: labels.pra,
  pr: 'Pts + Reb',
  pa: 'Pts + Ast',
  ra: 'Reb + Ast',
  stl: labels.stl,
  blk: labels.blk,
  stocks: 'Steals + Blocks',
  tov: labels.tov,
} as const;
export type Prop = keyof typeof props;
export type Market = 'winner' | 'spread' | 'total' | 'team' | 'player';
export type Leg = {
  market: Market;
  side: number;
  player: string;
  stat: Prop;
  under: boolean;
  line: number;
};
const combos: Partial<Record<Prop, Stat[]>> = {
  pr: ['pts', 'reb'],
  pa: ['pts', 'ast'],
  ra: ['reb', 'ast'],
  stocks: ['stl', 'blk'],
};

export function outcomes(m: Matchup, b: Batch, leg: Leg) {
  const { market, side, player, stat } = leg;
  const own = b.teams[side],
    other = b.teams[1 - side];
  if (market === 'team') return own.scores;
  if (market !== 'player')
    return own.scores.map((v, i) => (market === 'total' ? v + other.scores[i] : v - other.scores[i]));
  const ix = m.teams[side].players.findIndex((p) => p.id === player);
  const box = own.players[ix];
  if (!box || m.out.includes(player) || box.min.some((n) => !n)) return null;
  const parts = combos[stat]?.map((k) => series(box, k));
  return parts ? parts[0].map((v, i) => v + parts[1][i]) : series(box, stat as Stat);
}

export function grade(leg: Leg, values: number[]) {
  const { market, line, under } = leg;
  return values.map((v) =>
    Math.sign(market === 'winner' ? v : market === 'spread' ? v + line : under ? line - v : v - line),
  );
}

// Use the same draw index for every leg. A loss takes priority over a push.
export function breakdown(rows: number[][]) {
  if (!rows.length || !rows[0].length || rows.some((row) => row.length !== rows[0].length))
    throw Error('Unmatched draws');
  const n = rows[0].length;
  let hits = 0,
    pushes = 0;
  const wins = rows.map(() => 0),
    tied = rows.map(() => 0),
    soleMiss = rows.map(() => 0);
  for (let i = 0; i < n; i++) {
    let misses = 0,
      last = -1,
      push = false;
    rows.forEach((row, j) => {
      if (row[i] > 0) wins[j]++;
      else if (row[i] === 0) {
        push = true;
        tied[j]++;
      } else {
        misses++;
        last = j;
      }
    });
    if (misses === 1 && !push) soleMiss[last]++;
    if (!misses) {
      if (push) pushes++;
      else hits++;
    }
  }
  return {
    n,
    hits,
    pushes,
    losses: n - hits - pushes,
    wins,
    tied,
    soleMiss,
    independent: wins.reduce((p, w) => (p * w) / n, 1),
  };
}

export function marketKey(l: Leg) {
  switch (l.market) {
    case 'winner':
    case 'spread':
      return 'margin';
    case 'total':
      return 'total';
    case 'team':
      return 'team' + l.side;
    case 'player':
      return l.player + '-' + l.stat;
  }
}
export function implied(input: string, decimal: boolean) {
  const x = Number(input);
  if (!Number.isFinite(x) || !/^[+-]?\d+(\.\d+)?$/.test(input.trim())) return null;
  if (decimal) return x > 1 ? 1 / x : null;
  if (!Number.isSafeInteger(x) || Math.abs(x) < 100) return null;
  return x > 0 ? 100 / (100 + x) : -x / (100 - x);
}
export function title(m: Matchup, l: Leg) {
  const team = m.teams[l.side];
  if (l.market === 'winner') return team.code + ' to win';
  if (l.market === 'spread') return team.code + ' ' + (l.line > 0 ? '+' : '') + l.line;
  const what =
    l.market === 'player'
      ? team.players.find((p) => p.id === l.player)?.name + ' · ' + props[l.stat]
      : l.market === 'team'
        ? team.code + ' total'
        : 'Game total';
  return what + ' · ' + (l.under ? 'Under ' : 'Over ') + l.line;
}
