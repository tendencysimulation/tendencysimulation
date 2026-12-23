import { useMemo, useState } from 'react';
import { ScoreChart } from './charts';
import { CountSelect, Icon, TeamSwitch } from './ui';
import { gameDate, nickname, tipTime, type Fixture } from './schedule';
import {
  comma,
  mean,
  fixed,
  winPercentages,
  record,
  matchupSummary,
  type Batch,
  type Matchup,
} from './stats';

export type Controls = {
  count: number;
  setCount: (n: number) => void;
  pending: boolean;
  run: (seed?: number) => void;
};
export type Analytics = { match: Matchup; batch: Batch };
export const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
export function RunButton({ pending }: { pending: boolean }) {
  return (
    <button className="primary run" disabled={pending}>
      <Icon name="play" size={15} />
      {pending ? 'Simulating…' : 'Run simulation'}
    </button>
  );
}
export function ScorePanel({ batch, match }: Analytics) {
  const samples = useMemo(() => batch.teams.map((t) => t.scores), [batch]);
  return (
    <section className="score-panel">
      <div className="row">
        <h2>Score distribution</h2>
        <div className="legend">
          {match.teams.map((t) => (
            <span key={t.code}>
              <i />
              {t.code}
            </span>
          ))}
        </div>
      </div>
      <div className="muted subtitle">Final scores across {comma(batch.count)} simulations</div>
      <ScoreChart samples={samples} names={match.teams.map((t) => t.code)} />
      <div className="row axis-title">
        <span>Smoothed frequency</span>
        <span>Points scored</span>
      </div>
    </section>
  );
}
function Projections({ match, batch }: Analytics) {
  const [team, set] = useState(0);
  const { players } = match.teams[team];
  const stats = batch.teams[team].players;
  return (
    <section className="projection-panel">
      <div className="row">
        <h2>Player projections</h2>
        <TeamSwitch teams={match.teams} value={team} set={set} />
      </div>
      <table className="projections">
        <thead>
          <tr>
            <th>Player</th>
            <th>PTS</th>
            <th>REB</th>
            <th>AST</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {players.slice(0, 5).map((p, i) => (
            <tr key={p.id}>
              <td>
                <a className="name" href={'#players/' + p.id + '/projection'}>
                  <span className="jersey">{p.number}</span>
                  {p.name}
                </a>
              </td>
              {[stats[i].pts, stats[i].reb, stats[i].ast].map((arr, j) => (
                <td key={j}>{fixed(mean(arr))}</td>
              ))}
              <td>
                <Icon name="next" size={13} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <a className="text-link" href={'#players/' + players[0].id + '/projection'}>
        View all players <Icon name="arrow" />
      </a>
    </section>
  );
}

export function Hero(
  props: { controls: Controls } & (Analytics | { game: Fixture; names: Record<string, string> }),
) {
  const { count, setCount, run, pending } = props.controls;
  const featured = 'game' in props;
  const fixture = featured ? props.game : props.match;
  const teams = featured
    ? [props.game.home, props.game.away].map((code) => ({ code, name: props.names[code] }))
    : props.match.teams;
  const batch = featured ? null : props.batch;
  const summary = useMemo(() => batch && matchupSummary(batch), [batch]);
  return (
    <section
      className={featured ? 'hero feature' : 'hero'}
      aria-label="Matchup and simulated win frequencies"
    >
      <svg
        className="court"
        viewBox="0 0 1400 460"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <g id="halfCourt">
            <path d="M-144 -164a392 392 0 1 1 0 788M-120 98H104V362H-120" />
            <circle cx="104" cy="230" r="98" />
            <path d="M-144 56H-2M-144 404H-2" />
          </g>
        </defs>
        <use href="#halfCourt" />
        <use href="#halfCourt" transform="translate(1400 0) scale(-1 1)" />
      </svg>
      <div className="hero-body">
        <div className="date mono">
          {featured && (
            <>
              Featured game <span>/</span>{' '}
            </>
          )}
          {fixture.tipoff && (
            <>
              {gameDate(fixture.tipoff)} <span>/</span>{' '}
            </>
          )}
          {tipTime(fixture.tipoff)}
          {fixture.venue && (
            <>
              {' '}
              <span>/</span> {fixture.venue}
            </>
          )}
        </div>
        <h1 className="teams">
          {teams.map((t, i) => (
            <span className="team" key={t.code}>
              <svg className="team-title" role="img" aria-label={t.name} viewBox="0 0 500 126">
                <text
                  x="250"
                  y="116"
                  textAnchor="middle"
                  textLength={nickname(t.name).length > 6 ? 506 : 459}
                  lengthAdjust="spacingAndGlyphs"
                >
                  {nickname(t.name).toUpperCase()}
                </text>
              </svg>
              <span className="team-record mono">
                <b>{t.name.slice(0, -nickname(t.name).length).trim()}</b>
                <em>/</em>
                {featured ? t.code : record(props.match.teams[i])}
                <em>/</em>
                {i === 0 ? 'Home' : 'Away'}
              </span>
            </span>
          ))}
          <span className="vs">vs</span>
        </h1>
        {summary && (
          <div className="outlook">
            <div className="row win-freq">
              <b>{winPercentages(summary.rate)[0]}</b>
              <span className="mono">Simulated win rate</span>
              <b>{winPercentages(summary.rate)[1]}</b>
            </div>
            <div className="win-strip">
              <span style={{ width: 100 * summary.rate + '%' }} />
            </div>
            <div className="row score-pair">
              <b>{fixed(summary.scores[0])}</b>
              <span className="mono">Projected score</span>
              <b>{fixed(summary.scores[1])}</b>
            </div>
          </div>
        )}
        <form
          className="run-form"
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          <CountSelect value={count} set={setCount} disabled={pending} />
          <RunButton pending={pending} />
        </form>
        <p className="disclosure">Dec 23, 2026 rosters · Synthetic stats</p>
      </div>
    </section>
  );
}

export function Overview({ match, batch, controls }: { controls: Controls } & Analytics) {
  return (
    <>
      <Hero {...{ match, batch, controls }} />
      <div className="wrap">
        <div className="columns first">
          <ScorePanel match={match} batch={batch} />
          <Projections match={match} batch={batch} />
        </div>
        <div className="batch-bar row">
          <div className="mono">
            <span>Monte Carlo</span> / {comma(batch.count)} simulations / Seed {batch.seed}
            {batch.version === 'demo-3' && ' / v3 replay'}
          </div>
          <a className="text-link" href="#results">
            Inspect games <Icon name="arrow" />
          </a>
        </div>
        <div className="columns second">
          <section>
            <div className="row">
              <h2>Team comparison</h2>
              <span className="mono muted">40 demo games</span>
            </div>
            <table className="comparison">
              <thead>
                <tr>
                  <th>Season averages</th>
                  {match.teams.map((t) => (
                    <th key={t.code}>{t.code}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(['score', 'against', 'regulationPossessions'] as const).map((k, j) => (
                  <tr key={k}>
                    <td>{['Points scored', 'Points allowed', 'Regulation possessions'][j]}</td>
                    {match.teams.map((t) => (
                      <td key={t.code}>{fixed(mean(t.games.map((g) => g[k])))}</td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td>Last 5 games</td>
                  {match.teams.map((t) => (
                    <td key={t.code}>{record({ ...t, games: t.games.slice(-5) })}</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </section>
          <section className="fixture">
            <h2>Game details</h2>
            <dl>
              {[
                [match.venue ? 'Venue' : 'Home team', match.venue || match.teams[0].name],
                ['Roster date', 'Dec 23, 2026'],
                ['Rotation', '10 simulated participants per team'],
                ['Statistics', match.source],
                ['Demo history ends', 'Feb 26, 2026 · 11:59 PM PT'],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </>
  );
}
