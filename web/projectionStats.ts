import {
  labels,
  mean,
  series,
  type Appearance,
  type Line,
  type Player,
  type PlayerBatch,
  type Stat,
} from './stats.ts';

export type ColumnKey = Stat | 'ppg' | 'gp' | 'dreb' | 'fg%' | '3p%' | 'ft%';
type Values = Record<ColumnKey, number | null>;

const boxKeys = (Object.keys(labels) as Stat[]).filter((k) => k !== 'pra');
const percentage = (made: number, attempts: number) => (attempts ? (100 * made) / attempts : null);

function values(games: Appearance[], sim?: PlayerBatch): Values {
  // Historical logs contain confirmed appearances, even if minutes rounded to zero.
  // In simulation arrays, zero minutes identify a draw in which the player sat.
  const n = sim ? sim.min.reduce((count, minutes) => count + Number(minutes > 0), 0) : games.length;
  const totals = {} as Line;
  const result = {} as Values;
  for (const key of boxKeys) {
    let total = 0;
    if (sim) {
      const column = sim[key];
      for (let i = 0; i < column.length; i++) {
        if (sim.min[i] > 0) total += column[i];
      }
    } else {
      for (const game of games) total += game.line[key];
    }
    totals[key] = total;
    result[key] = n ? total / n : null;
  }

  result.gp = games.length;
  result.ppg = games.length ? mean(games.map((g) => g.line.pts)) : null;
  result.pra = n ? (totals.pts + totals.reb + totals.ast) / n : null;
  result.dreb = n ? (totals.reb - totals.oreb) / n : null;
  // Pool makes and attempts so a one-shot game cannot outweigh a high-volume game.
  result['fg%'] = percentage(totals.fgm, totals.fga);
  result['3p%'] = percentage(totals.tpm, totals.tpa);
  result['ft%'] = percentage(totals.ftm, totals.fta);
  return result;
}

export function projectionValues(player: Player, sim: PlayerBatch): Values {
  return values(player.games, sim);
}

export function historyValues(games: Appearance[]): Values {
  return values(games);
}

/** Count which player recorded more of a stat in each shared draw. */
export function headToHead(left: PlayerBatch, right: PlayerBatch, stat: Stat) {
  const n = left.min.length;
  for (const player of [left, right]) {
    if (Object.values(player).some((column) => column.length !== n)) {
      throw new Error('Paired simulations must have matching lengths');
    }
  }
  // Filtering each player's series independently could compare different games.
  const a = series(left, stat);
  const b = series(right, stat);
  const counts = { left: 0, tied: 0, right: 0, count: 0 };
  for (let i = 0; i < n; i++) {
    if (left.min[i] <= 0 || right.min[i] <= 0) continue;
    counts.count++;
    if (a[i] > b[i]) counts.left++;
    else if (a[i] < b[i]) counts.right++;
    else counts.tied++;
  }
  return counts;
}
