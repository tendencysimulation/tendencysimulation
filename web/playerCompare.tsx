import { useMemo, useState } from 'react';
import type { Analytics } from './matchup';
import { Dialog, Icon } from './ui';
import { status } from './availability';
import { headToHead } from './projectionStats';
import {
  abbr,
  comma,
  describe,
  fixed,
  labels,
  mean,
  metric,
  pct,
  series,
  type Appearance,
  type Player,
  type PlayerBatch,
  type Stat,
} from './stats';

type Choice = { player: Player; code: string; sim: PlayerBatch; available: boolean };
type Props = Analytics & {
  initialTeam: number;
  initialId?: string;
  initialStat: Stat;
  close: () => void;
};
const metrics = Object.keys(labels) as Stat[];

function summarize(choice: Choice, stat: Stat) {
  const values = series(choice.sim, stat, true);
  const { average, median, low, high } = describe(values);
  const history = (games: Appearance[]) =>
    games.length ? (
      <>
        {fixed(mean(games.map((g) => metric(g.line, stat))))} <small>{games.length} GP</small>
      </>
    ) : (
      '—'
    );
  return {
    average: fixed(average),
    median: fixed(median),
    range: fixed(low) + '–' + fixed(high),
    season: history(choice.player.games),
    recent: history(choice.player.games.slice(-5)),
  };
}

export function PlayerCompare({ match, batch, initialTeam, initialId, initialStat, close }: Props) {
  const teams = useMemo(
    () =>
      match.teams.map((team, t) =>
        team.players.map((player, i) => {
          const sim = batch.teams[t].players[i];
          return {
            player,
            code: team.code,
            sim,
            available: status(match, team.code, player.id) !== 'Out' && sim.min.some((n) => n > 0),
          };
        }),
      ),
    [match, batch],
  );
  const [left, first] = useState(
    () => initialId ?? teams[initialTeam].find((p) => p.available)!.player.id,
  );
  const [right, second] = useState(
    () =>
      teams[1 - initialTeam]
        .filter((p) => p.available)
        .reduce((best, p) => (mean(p.sim.pts) > mean(best.sim.pts) ? p : best)).player.id,
  );
  const [stat, select] = useState(initialStat);
  const choices = teams.flat();
  const pair = [left, right].map((id) => choices.find((c) => c.player.id === id)!);
  const [a, b] = pair;
  const lines = useMemo(() => [summarize(a, stat), summarize(b, stat)], [a, b, stat]);
  const rates = useMemo(() => headToHead(a.sim, b.sim, stat), [a, b, stat]);
  const frequency = [rates.left, rates.tied, rates.right];
  const rows = [
    ['median', 'Median'],
    ['range', 'P10 – P90'],
    ['season', 'Season'],
    ['recent', 'Last 5'],
  ] as const;
  return (
    <Dialog title="Compare players" onClose={close}>
      <div className="duel">
        <div className="row duel-metric">
          <label className="select">
            <select
              aria-label="Comparison statistic"
              value={stat}
              onChange={(e) => select(e.target.value as Stat)}
            >
              {metrics.map((k) => (
                <option value={k} key={k}>
                  {labels[k]}
                </option>
              ))}
            </select>
            <Icon name="down" size={14} />
          </label>
          <span className="mono">{comma(rates.count)} simulations</span>
        </div>
        <div className="duel-people">
          {pair.map((person, i) => (
            <label key={i}>
              <span className="mono">
                {person.code} / #{person.player.number}
              </span>
              <span className="select">
                <select
                  aria-label={i ? 'Second player' : 'First player'}
                  value={person.player.id}
                  onChange={(e) => (i ? second : first)(e.target.value)}
                >
                  {teams.map((group, t) => (
                    <optgroup label={match.teams[t].name} key={t}>
                      {group.map((c) => (
                        <option
                          key={c.player.id}
                          value={c.player.id}
                          disabled={!c.available || c.player.id === pair[1 - i].player.id}
                        >
                          {c.player.name}
                          {!c.available ? ' · Out' : ''}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <Icon name="down" size={14} />
              </span>
              <strong>{person.player.name}</strong>
            </label>
          ))}
        </div>
        <table className="duel-lines" aria-label={labels[stat] + ' comparison'}>
          <thead className="projection-sr">
            <tr>
              <th>{a.player.name}</th>
              <th>Measure</th>
              <th>{b.player.name}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="duel-means">
              <td>{lines[0].average}</td>
              <th scope="row">Projected {abbr(stat)}</th>
              <td>{lines[1].average}</td>
            </tr>
            {rows.map(([key, title]) => (
              <tr key={key}>
                <td>{lines[0][key]}</td>
                <th scope="row">{title}</th>
                <td>{lines[1][key]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="duel-outcomes" aria-live="polite" aria-atomic="true">
          <h3>
            {stat === 'pts'
              ? 'Who scored more?'
              : 'Who had more ' + (stat === 'pra' ? 'PRA' : labels[stat].toLowerCase()) + '?'}
          </h3>
          <div className="duel-bar" aria-hidden="true">
            {frequency.map((count, i) => (
              <span key={i} style={{ flexGrow: count }} />
            ))}
          </div>
          <div className="duel-rates">
            {[a.player.name, 'Tie', b.player.name].map((label, i) => (
              <div key={i}>
                <b>{pct(frequency[i] / rates.count)}</b>
                <span>{label}</span>
              </div>
            ))}
          </div>
        </div>
        <p className="note">
          Each draw compares both players in the same simulated game. P10–P90 shows the middle 80% of
          each player’s results. Historical averages show games played (GP).
          {pair.some((c) => !c.player.games.length) &&
            ' Players without season data use reserve estimates.'}
        </p>
      </div>
    </Dialog>
  );
}
