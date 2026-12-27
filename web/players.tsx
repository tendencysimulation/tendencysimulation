import { status, ReportLink } from './availability';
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
  mean,
  sample,
  usage,
  shooting,
  series,
  metric,
  describe,
  histogram,
  type Player,
  type PlayerBatch,
  type Stat,
} from './stats';
import type { Analytics } from './matchup';
import type { GraphicData } from './graphic';
import { gameDate } from './schedule';
import './profile.css';

type Props = Analytics & {
  initialSample?: string;
  id: string;
  projected: boolean;
  share: (d: GraphicData[]) => void;
  profileGraphic: Ref<GraphicData | null>;
};
const stats = Object.keys(labels) as Stat[];
const logFields: Stat[] = [
  'min',
  'pts',
  'reb',
  'ast',
  'stl',
  'blk',
  'tov',
  'tpm',
  'pra',
  'fgm',
  'fga',
  'tpa',
  'ftm',
  'fta',
  'oreb',
];
function Threshold({ values, stat }: { values: number[]; stat: Stat }) {
  const [cut, set] = useState(() => describe(values).median);
  const { below, equal, above } = compare(values, cut);
  const max = Math.max(...values) + 1;
  const bins = histogram([values], binWidth(values));
  const common = bins.reduce((best, b) => (best.counts[0] >= b.counts[0] ? best : b));
  return (
    <>
      <Bars values={values} threshold={cut} label={abbr(stat)} />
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
              step="0.5"
              max={max}
              value={cut}
              onChange={(e) => set(Math.max(0, Math.min(max, Math.round(+e.target.value * 2) / 2)))}
            />
            {abbr(stat)}
          </label>
        </div>
        <input
          aria-label="Adjust threshold"
          type="range"
          value={cut}
          min="0"
          step="0.5"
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

function ProjectionContext({
  player,
  opponent,
  simulation,
  stat,
  played,
}: {
  player: Player;
  opponent: string;
  simulation: PlayerBatch;
  stat: Stat;
  played: number;
}) {
  const recent = player.games.slice(-10);
  const against = sample(player, opponent, 'vs');
  const groups = [
    { name: 'Season', games: player.games },
    { name: 'Last ' + recent.length, games: recent },
    { name: 'vs ' + opponent, games: against },
  ];
  const total = simulation.min.length;
  if (!player.games.length)
    return (
      <p className="note">
        Reserve estimate · No season appearances. This projection uses pooled league rates and minutes
        estimated from season debuts.
      </p>
    );
  const metrics: Stat[] = ['min', 'fga', 'fta', 'pts'];
  return (
    <div className="context">
      <div className="context-strip" aria-label="Historical per-game averages">
        {groups
          .filter((_, i) => i !== 1 || recent.length < player.games.length)
          .map(({ name, games }) => (
            <div key={name}>
              <span className="mono">
                {name} · {games.length} GP
              </span>
              <strong>{games.length ? fixed(mean(games.map((g) => metric(g.line, stat)))) : '—'}</strong>
              <small>{abbr(stat)}</small>
            </div>
          ))}
      </div>
      <details>
        <summary>How the projection compares</summary>
        <table>
          <thead>
            <tr>
              <th>Average</th>
              {metrics.map((k) => (
                <th key={k}>{abbr(k)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Season</td>
              {metrics.map((k) => (
                <td key={k}>{fixed(mean(player.games.map((g) => metric(g.line, k))))}</td>
              ))}
            </tr>
            <tr>
              <td>Simulation</td>
              {metrics.map((k) => (
                <td key={k}>{fixed(mean(series(simulation, k, true)))}</td>
              ))}
            </tr>
          </tbody>
        </table>
        <p className="note">
          Season averages count appearances. The model draws minutes from recent rotations and
          distributes attempts using season rates, team pace and the opposing defense.{' '}
          {!against.length && 'No appearances against ' + opponent + ' this season. '}Prior meetings
          adjust team scoring only.
        </p>
      </details>
      <p className="note">
        Played in {comma(played)} of {comma(total)} simulations.
      </p>
    </div>
  );
}

export function Players({ match, batch, id, projected, share, profileGraphic, initialSample }: Props) {
  const [stat, select] = useState<Stat>('pts');
  const [filter, set] = useState(
    initialSample && ['5', '10', '20', 'vs'].includes(initialSample) ? initialSample : 'season',
  );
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
  const games = sample(player, opponent, filter);
  const lines = games.map((g) => g.line);
  const seasonCount = player.games.length;
  const through = gameDate(match.lastGameDate + 'T12:00:00Z');
  const clubs = Array.from(new Set(games.map((g) => g.team)));
  const filters = [
    ['5', 'Last 5'],
    ['10', 'Last 10'],
    ['20', 'Last 20'],
    ['season', 'Season'],
    ['vs', 'vs ' + opponent],
    ['home', 'Home'],
    ['away', 'Away'],
  ];
  const path = (name: string) => '#players/' + name + (projected ? '/projection' : '');
  const simulation = batch.teams[t].players[p];
  const played = simulation.min.filter((minutes) => minutes > 0).length;
  const designation = status(match, team.code, player.id);
  const column = (key: Stat) => (projected ? series(simulation, key) : lines.map((l) => metric(l, key)));
  const values = projected && !played ? [] : column(stat);
  const statsSummary = values.length ? describe(values) : null;
  const allZero = !values.some((n) => n > 0);
  const population = projected
    ? 'vs ' + opponent + (seasonCount ? ' · Simulation' : ' · Reserve estimate')
    : filters.find(([key]) => key === filter)![1] + ' · ' + clubs.join(' / ');
  const graphic: GraphicData | null =
    !statsSummary || allZero
      ? null
      : {
          title: player.name,
          subtitle: labels[stat] + ' · ' + population,
          type: projected ? 'projection' : 'history',
          values,
          value: fixed(statsSummary.average),
          label: 'Mean ' + abbr(stat),
          date: projected ? gameDate(match.tipoff) : 'Through ' + through,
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
        <div className="profile-source">
          <span>
            {projected ? 'Simulated vs ' + opponent : '2026–27 regular season'}
            {' · '}Data through {through}
          </span>
          <a href={match.dataUrl} target="_blank" rel="noreferrer">
            {match.source === 'SportsDataverse' ? 'ESPN via SportsDataverse' : match.source} ↗
          </a>
          {match.lastGameDate >= '2026-12-23' && (
            <a
              target="_blank"
              rel="noreferrer"
              href={
                'https://www.espn.com/nba/scoreboard/_/date/' + match.lastGameDate.replaceAll('-', '')
              }
            >
              {through.split(',')[0]} finals · ESPN ↗
            </a>
          )}
        </div>
        {projected && (
          <div className="profile-source status-line">
            <strong>
              {match.lineup === 'report' ? designation : 'Scenario'} ·{' '}
              {match.out.includes(player.id) ? 'Excluded' : 'Included'}
            </strong>
            <ReportLink report={match.availability} />
          </div>
        )}
        {!projected && seasonCount > 0 && (
          <div className="filters">
            {filters.map(([k, v]) => (
              <button key={k} aria-pressed={filter === k} onClick={() => set(k)}>
                {v}
              </button>
            ))}
          </div>
        )}
        {!statsSummary ? (
          <p className="note no-games" role="status">
            {projected && match.out.includes(player.id)
              ? match.lineup === 'custom' && !match.availability?.teams[team.code]?.[player.id]
                ? 'Manually excluded from this scenario. No simulated minutes or shots.'
                : 'Listed ' +
                  designation +
                  ' on the NBA injury report. Choose Full health to include listed players.'
              : !seasonCount
                ? 'No recorded appearances this season.'
                : projected
                  ? 'No simulated minutes across ' +
                    comma(batch.count) +
                    ' games. This run has no player projection.'
                  : filter === 'vs'
                    ? 'No appearances against ' + opponent + ' this season. Choose another filter.'
                    : 'No appearances in this sample. Choose another filter.'}
          </p>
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
                {comma(values.length)}{' '}
                {projected
                  ? values.length === 1
                    ? 'simulation'
                    : 'simulations'
                  : values.length === 1
                    ? 'appearance'
                    : 'appearances'}
              </span>
            </div>
            {projected ? (
              <ProjectionContext {...{ player, opponent, simulation, stat, played }} />
            ) : (
              clubs.some((club) => club !== team.code) && (
                <p className="note sample-note">Appeared for {clubs.join(' and ')} in this sample.</p>
              )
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
            {allZero ? (
              <p className="note no-games">
                {labels[stat]} recorded as zero in every {projected ? 'simulation' : 'appearance'} in
                this sample.
              </p>
            ) : projected ? (
              <Threshold
                key={player.id + stat + batch.seed + ':' + batch.count}
                values={values}
                stat={stat}
              />
            ) : (
              <>
                <Bars values={values} games={games} label={abbr(stat)} />
                <div className="row axis-title">
                  <span>Orange · At or above average</span>
                  <span>Game date</span>
                </div>
              </>
            )}
            {!projected && games.length < 10 && (
              <p className="note">
                Small sample of {games.length} {games.length === 1 ? 'appearance' : 'appearances'}. A
                single performance can shift the average substantially.
              </p>
            )}
            <h2>{projected ? 'Simulated averages' : 'Per-game averages'}</h2>
            <div className="stat-list">
              {stats.map((k) => (
                <button key={k} aria-pressed={k === stat} title={labels[k]} onClick={() => select(k)}>
                  <span className="mono">{abbr(k)}</span>
                  {fixed(mean(column(k)))}
                </button>
              ))}
              {!projected &&
                [
                  ['FG%', shooting(lines, 'fgm', 'fga')],
                  ['3P%', shooting(lines, 'tpm', 'tpa')],
                  ['FT%', shooting(lines, 'ftm', 'fta')],
                  ['USG%', usage(games)],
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
                <p className="note">
                  Minutes are rounded in the source. Usage estimates each player’s share of team plays.
                  {lines.some((l) => !l.min) && ' A recorded appearance can round to zero minutes.'}
                </p>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Game</th>
                        <th>Result</th>
                        {logFields.map((k) => (
                          <th key={k} title={labels[k]}>
                            {abbr(k)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[...games].reverse().map((g) => (
                        <tr key={g.gameId}>
                          <td>
                            {g.date.slice(5).replace('-', '/')} {g.team} {g.home ? 'vs' : '@'}{' '}
                            {g.opponent}
                          </td>
                          <td>
                            {g.score > g.against ? 'W' : 'L'} {g.score}–{g.against}
                            {g.ot > 0 && ' ' + (g.ot === 1 ? '' : g.ot) + 'OT'}
                          </td>
                          {logFields.map((k) => (
                            <td key={k}>{metric(g.line, k)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            {graphic && (
              <div className="actions">
                <button className="secondary" onClick={exportPlayer}>
                  <Icon name="export" />
                  Export {projected ? 'projection' : 'game history'}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
