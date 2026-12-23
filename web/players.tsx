import { useState, useImperativeHandle, type Ref } from 'react';
import { Bars, binWidth } from './charts';
import { Icon, TeamSwitch } from './ui';
import {
  labels,
  abbr,
  pct,
  compare,
  comma,
  fixed,
  sample,
  usage,
  shooting,
  series,
  metric,
  describe,
  histogram,
  type Stat,
} from './stats';
import type { Analytics } from './matchup';
import type { GraphicData } from './graphic';
import { gameDate } from './schedule';

type Props = Analytics & {
  id: string;
  projected: boolean;
  share: (d: GraphicData[]) => void;
  profileGraphic: Ref<GraphicData | null>;
};
const stats = Object.keys(labels) as Stat[];
function Threshold({ values, stat }: { values: number[]; stat: Stat }) {
  const [cut, set] = useState(Math.round(describe(values).median));
  const { below, equal, above } = compare(values, cut);
  const max = Math.max(...values) + 1;
  const bins = histogram([values], binWidth(values));
  const common = bins.reduce((best, b) => (best.counts[0] >= b.counts[0] ? best : b));
  return (
    <>
      <Bars values={values} threshold={cut} />
      <div className="row axis-title">
        <span>
          Orange · {cut}+ {abbr(stat)}
        </span>
        <span>Share of games · Bin size {binWidth(values)}</span>
      </div>
      <p className="note">
        Most frequent bin{' '}
        <b>
          {common.low}
          {common.low === common.high ? '' : '–' + common.high} {abbr(stat)}
        </b>{' '}
        · {pct(common.counts[0] / values.length)} of simulations
      </p>
      <div className="threshold">
        <div className="row">
          <h3>Threshold</h3>
          <label>
            <input
              aria-label="Threshold"
              type="number"
              min="0"
              max={max}
              value={cut}
              onChange={(e) => set(Math.max(0, Math.min(max, Math.floor(+e.target.value))))}
            />
            {abbr(stat)}
          </label>
        </div>
        <input
          aria-label="Adjust threshold"
          type="range"
          value={cut}
          min="0"
          max={max}
          onChange={(e) => set(+e.target.value)}
        />
        <div className="split" aria-live="polite">
          {['Below', 'Exactly', 'Above'].map((name, i) => (
            <div key={name}>
              <div className="mono">
                {name} {cut}
              </div>
              <b>{pct([below, equal, above][i] / values.length)}</b>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

export function Players({ match, batch, id, projected, share, profileGraphic }: Props) {
  const [stat, select] = useState<Stat>('pts');
  const [filter, set] = useState('10');
  const t = Math.max(
    0,
    match.teams.findIndex((team) => team.players.some((p) => p.id === id)),
  );
  const team = match.teams[t];
  const p = Math.max(
    0,
    team.players.findIndex((player) => player.id === id),
  );
  const player = team.players[p];
  const opponent = match.teams[1 - t].code;
  const games = sample(
    { ...team, games: team.games.filter((g) => g.lines[p].min > 0) },
    opponent,
    filter,
  );
  const lines = games.map((g) => g.lines[p]);
  const filters = [
    ['5', 'Last 5'],
    ['10', 'Last 10'],
    ['20', 'Last 20'],
    ['40', 'Season'],
    ['vs', 'vs ' + opponent],
    ['home', 'Home'],
    ['away', 'Away'],
  ];
  const path = (name: string) => '#players/' + name + (projected ? '/projection' : '');
  const values = projected ? series(batch.teams[t].players[p], stat) : lines.map((l) => metric(l, stat));
  const statsSummary = values.length ? describe(values) : null;
  const appearances = projected
    ? batch.teams[t].players[p].min.filter((v) => v > 0).length
    : games.length;
  const summary = (k: Stat) =>
    fixed(
      describe(projected ? series(batch.teams[t].players[p], k) : lines.map((l) => metric(l, k)))
        .average,
    );
  const graphic: GraphicData | null = statsSummary && {
    title: player.name,
    subtitle:
      labels[stat] + ' · ' + (projected ? 'vs ' + opponent : filters.find((f) => f[0] === filter)![1]),
    type: projected ? 'projection' : 'history',
    values,
    value: fixed(statsSummary.average),
    label: 'Mean ' + abbr(stat),
    date: projected ? gameDate(match.tipoff) : 'Through Feb 26, 2026',
    note:
      'Median ' +
      fixed(statsSummary.median) +
      ' · 10th–90th percentile ' +
      fixed(statsSummary.low) +
      '–' +
      fixed(statsSummary.high),
  };
  useImperativeHandle<GraphicData | null, GraphicData | null>(profileGraphic, () => graphic);
  const exportPlayer = () => graphic && share([graphic]);
  return (
    <div className="wrap players">
      <aside>
        <div className="row">
          <h2>Players</h2>
          <TeamSwitch
            teams={match.teams}
            value={t}
            set={(i) => (location.hash = path(match.teams[i].players[0].id))}
          />
        </div>
        <div className="roster">
          {team.players.map((pl, i) => (
            <a href={path(pl.id)} className={p === i ? 'chosen' : ''} key={pl.id}>
              <span className="jersey">{pl.number}</span>
              {pl.name}
              <span className="pos">{pl.position}</span>
            </a>
          ))}
        </div>
        <label className="select roster-mobile">
          <select
            aria-label="Player"
            value={player.id}
            onChange={(e) => (location.hash = path(e.target.value))}
          >
            {team.players.map((pl) => (
              <option key={pl.id} value={pl.id}>
                {pl.name}
              </option>
            ))}
          </select>
          <Icon name="down" />
        </label>
      </aside>
      <section className="profile">
        <div className="mono muted">
          {team.code} / #{player.number} / {player.position} {player.twoWay && '/ Two-way'} /{' '}
          <a href={match.rosterSources[t]} target="_blank" rel="noreferrer">
            NBA roster · {gameDate(match.rosterDate + 'T12:00:00Z')} ↗
          </a>
        </div>
        <div className="row">
          <h1>{player.name}</h1>
          <button
            className="icon"
            disabled={!graphic}
            aria-label="Export player graphic"
            onClick={exportPlayer}
          >
            <Icon name="export" size={20} />
          </button>
        </div>
        <div className="tabs">
          <a className={projected ? '' : 'active'} href={'#players/' + player.id}>
            Game history
          </a>
          <a className={projected ? 'active' : ''} href={'#players/' + player.id + '/projection'}>
            Simulation
          </a>
        </div>
        {!projected && (
          <div className="filters">
            {filters.map(([k, v]) => (
              <button key={k} aria-pressed={filter === k} onClick={() => set(k)}>
                {v}
              </button>
            ))}
          </div>
        )}
        {!statsSummary ? (
          <p className="note">No appearances in this synthetic sample. Choose another filter.</p>
        ) : (
          <>
            <div className="row metric-row">
              <label className="select">
                <select
                  aria-label="Statistic"
                  value={stat}
                  onChange={(e) => select(e.target.value as Stat)}
                >
                  {stats.map((k) => (
                    <option key={k} value={k}>
                      {labels[k]}
                    </option>
                  ))}
                </select>
                <Icon name="down" />
              </label>
              <span className="mono muted">
                {comma(values.length)} {projected ? 'simulations' : 'demo appearances'}
              </span>
            </div>
            {projected && appearances < values.length && (
              <p className="note">
                Played in {comma(appearances)} of {comma(values.length)} simulations. Projections include
                zero-minute games.
              </p>
            )}
            <div className="split">
              {[
                statsSummary.average,
                statsSummary.median,
                statsSummary.sd,
                statsSummary.low,
                statsSummary.high,
              ].map((v, i) => (
                <div key={i}>
                  <span className="mono">{['Mean', 'Median', 'Std dev', 'P10', 'P90'][i]}</span>
                  <b>{fixed(v)}</b>
                </div>
              ))}
            </div>
            {projected ? (
              <Threshold
                key={player.id + stat + batch.seed + ':' + batch.count}
                values={values}
                stat={stat}
              />
            ) : (
              <>
                <Bars values={values} games={games} />
                <div className="row axis-title">
                  <span>Orange · At or above average</span>
                  <span>Game date</span>
                </div>
                {games.length < 10 && (
                  <p className="note">
                    Small sample of {games.length} games. A single performance can shift this average
                    substantially.
                  </p>
                )}
              </>
            )}
            <h2>{projected ? 'Simulated averages' : 'Per-game averages'}</h2>
            <div className="stat-list">
              {stats.map((k) => (
                <button key={k} aria-pressed={k === stat} title={labels[k]} onClick={() => select(k)}>
                  <span className="mono">{abbr(k)}</span>
                  {summary(k)}
                </button>
              ))}
              {!projected &&
                [
                  ['FG%', shooting(lines, 'fgm', 'fga')],
                  ['3P%', shooting(lines, 'tpm', 'tpa')],
                  ['FT%', shooting(lines, 'ftm', 'fta')],
                  ['USG%', usage(games, p)],
                ].map(([k, v]) => (
                  <div key={k}>
                    <span className="mono">{k}</span>
                    {v}
                  </div>
                ))}
            </div>
            {!projected && (
              <>
                <h2>Game log</h2>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          'Game',
                          'Result',
                          'MIN',
                          'PTS',
                          'REB',
                          'AST',
                          'STL',
                          'BLK',
                          'TOV',
                          '3PM',
                          'PRA',
                        ].map((k) => (
                          <th key={k}>{k}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[...games].reverse().map((g) => (
                        <tr key={g.date}>
                          <td>
                            {g.date.slice(5).replace('-', '/')} {g.home ? 'vs' : '@'} {g.opponent}
                          </td>
                          <td>
                            {g.score > g.against ? 'W' : 'L'} {g.score}–{g.against}
                          </td>
                          {(
                            ['min', 'pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'tpm', 'pra'] as const
                          ).map((k) => (
                            <td key={k}>{metric(g.lines[p], k)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <div className="actions">
              <button className="secondary" onClick={exportPlayer}>
                <Icon name="export" />
                Export {projected ? 'projection' : 'game history'}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
