import { Rotation, ReportLink } from './availability';
import { Projections } from './projections';
import { useMemo, type ReactNode } from 'react';
import { ScoreChart } from './charts';
import { CountSelect, Icon } from './ui';
import {
  gameDate,
  gameStatus,
  hasScore,
  nickname,
  tipTime,
  Source,
  type Fixture,
  type Slate,
} from './schedule';
import {
  comma,
  mean,
  pct,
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
  openLineups: (seed?: number) => void;
  loadingLineups: boolean;
  lineupLabel: string;
};
export type Analytics = { match: Matchup; batch: Batch };
export const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
export function LineupButton({ controls, seed }: { controls: Controls; seed?: number }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className="text-link lineup-open"
      disabled={controls.pending}
      onClick={() => controls.openLineups(seed)}
    >
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M2 6h4m4 0h8M2 14h8m4 0h4" />
        <circle cx="8" cy="6" r="2" />
        <circle cx="12" cy="14" r="2" />
      </svg>
      {controls.loadingLineups ? 'Loading rosters…' : 'Edit lineups'}
    </button>
  );
}
export function RunButton({ pending }: { pending: boolean }) {
  return (
    <button className="primary run" disabled={pending}>
      <Icon name="play" size={15} />
      {pending ? 'Simulating…' : 'Run simulation'}
    </button>
  );
}
function GameOutcomes({ batch }: Pick<Analytics, 'batch'>) {
  const data = useMemo(() => {
    const { margin } = matchupSummary(batch);
    const within = margin.filter((m) => Math.abs(m) <= 5).length;
    const overtime = batch.ot.filter((n) => n > 0).length;
    const averageTotal = mean(batch.teams[0].scores) + mean(batch.teams[1].scores);
    return [
      [
        'Avg. total points',
        fixed(averageTotal),
        'Average final points from both teams, including overtime',
      ],
      ['Within 5 pts', pct(within / batch.count), 'Share of games decided by five points or fewer'],
      ['Overtime', pct(overtime / batch.count), 'Share of games that reached overtime'],
    ];
  }, [batch]);
  return (
    <dl className="game-outcomes" aria-label="Simulated outcomes">
      {data.map(([name, value, help]) => (
        <div title={help} key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ScorePanel({ batch, match, outcomes = false }: Analytics & { outcomes?: boolean }) {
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
      {outcomes && <GameOutcomes batch={batch} />}
    </section>
  );
}
export type Replay = {
  home: string;
  away: string;
  date: string;
  actual: number[];
  forecast: number[];
  availability: { tipoff: string; asOf: string };
};
type ScoreProps = { liveGame?: Fixture; latestStats?: string; slate?: Slate };
export function Hero(
  props: { controls: Controls } & ScoreProps &
    (Analytics | { game: Fixture; names: Record<string, string>; cover?: Replay }),
) {
  const { count, setCount, run, pending } = props.controls;
  const featured = 'game' in props;
  const cover = featured ? props.cover : undefined;
  const current = cover ? undefined : (props.liveGame ?? (featured ? props.game : undefined));
  const fixture = current ?? (featured ? props.game : props.match);
  const listing =
    props.slate &&
    (!current?.tipoff || gameDate(current.tipoff) === gameDate(props.slate.date + 'T12:00:00Z'))
      ? props.slate
      : undefined;
  const label = current ? gameStatus(current, listing) : '';
  const scored = current && hasScore(current);
  const lastStats = featured
    ? (props.latestStats ?? props.slate?.latestStats)
    : props.match.lastGameDate;
  const teams = featured
    ? [props.game.home, props.game.away].map((code) => ({ code, name: props.names[code] }))
    : props.match.teams;
  const batch = featured ? null : props.batch;
  const summary = useMemo(() => batch && matchupSummary(batch), [batch]);
  return (
    <section
      className={featured ? 'hero feature' : 'hero'}
      aria-label={cover ? 'Simulated scores and final result' : 'Matchup and simulated win frequencies'}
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
              {cover ? 'Final · Replay' : 'Featured game'} <span>/</span>{' '}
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
        {current && label && (
          <div
            className="outlook actual-score"
            data-state={current.state}
            data-current={listing?.feedState === 'current' && !listing.disconnected}
            role="status"
          >
            <div className="score-now">
              <b>{scored && current.homeScore}</b>
              <span className="mono">{label}</span>
              <b>{scored && current.awayScore}</b>
            </div>
          </div>
        )}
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
              <span className="mono">{scored ? 'Pregame mean' : 'Projected score'}</span>
              <b>{fixed(summary.scores[1])}</b>
            </div>
          </div>
        )}
        {cover ? (
          <>
            <div className="outlook cover">
              <div className="row win-freq">
                <b>{cover.actual[0]}</b>
                <span className="mono">Final score</span>
                <b>{cover.actual[1]}</b>
              </div>
              <div className="row score-pair">
                <b>{fixed(cover.forecast[0])}</b>
                <span className="mono">Simulated mean</span>
                <b>{fixed(cover.forecast[1])}</b>
              </div>
            </div>
            <div className="run-form">
              <a className="primary" href="#results/recap">
                Compare all 15 games <Icon name="arrow" />
              </a>
            </div>
            <p className="disclosure">Dec 23 replay · 10,000 simulations per game · Seed 42</p>
          </>
        ) : (
          <>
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
            <div className="lineup-summary">
              <LineupButton controls={props.controls} />
              {featured && (
                <a className="text-link" href="#matchup/parlay">
                  Parlay builder <Icon name="arrow" />
                </a>
              )}
              <span>
                {props.controls.lineupLabel ||
                  (current?.reportTime || (!featured && props.match.availability)
                    ? 'Using injury report'
                    : 'All players included')}
              </span>
            </div>
            <div className="disclosure score-disclosure">
              {featured ? (
                <span>
                  {scored ? 'Pregame simulation' : '2026–27 season'}
                  {lastStats && ' · Stats through ' + gameDate(lastStats + 'T12:00:00Z')}
                  {props.slate?.statsPending && ' · New box scores pending'}
                </span>
              ) : (
                props.match.availability && <ReportLink report={props.match.availability} />
              )}
              {listing && <Source listing={listing} />}
              {scored && current.gameId && /^\d+$/.test(current.gameId) && (
                <a
                  href={'https://www.espn.com/nba/boxscore/_/gameId/' + current.gameId}
                  target="_blank"
                  rel="noreferrer"
                >
                  Box score ↗
                </a>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

export function Overview({
  match,
  batch,
  controls,
  parlay,
  ...scores
}: { controls: Controls; parlay?: ReactNode } & Analytics & ScoreProps) {
  return (
    <>
      <Hero {...{ match, batch, controls }} {...scores} />
      <div className="wrap">
        <div className="match-tools">
          <a href="#matchup" aria-current={!parlay ? 'page' : undefined}>
            Overview
          </a>
          <a href="#matchup/parlay" aria-current={parlay ? 'page' : undefined}>
            Parlay builder
          </a>
        </div>
        <Rotation match={match} />
        {parlay || (
          <>
            <div className="columns first">
              <ScorePanel match={match} batch={batch} outcomes />
              <Projections match={match} batch={batch} />
            </div>
            <div className="batch-bar row">
              <div className="mono">
                <span>Monte Carlo</span> / {comma(batch.count)} simulations / Seed {batch.seed}
              </div>
              <a className="text-link" href="#results">
                Inspect games <Icon name="arrow" />
              </a>
            </div>
            <div className="columns second">
              <section>
                <div className="row">
                  <h2>Team comparison</h2>
                  <span className="mono muted">2026–27</span>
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
                    <tr>
                      <td>Games played</td>
                      {match.teams.map((t) => (
                        <td key={t.code}>{t.games.length}</td>
                      ))}
                    </tr>
                    {(['score', 'against', 'regulationPossessions'] as const).map((k, j) => (
                      <tr key={k}>
                        <td>{['Points scored', 'Points allowed', 'Est. pace per 48'][j]}</td>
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
              <PriorMeetings match={match} />
            </div>
          </>
        )}
      </div>
    </>
  );
}

function PriorMeetings({ match }: { match: Matchup }) {
  const [home, away] = match.teams;
  const past = home.games.filter((g) => g.opponent === away.code).reverse();
  const { forecast: f } = match;
  return (
    <section className="prior">
      <div className="row">
        <h2>Head-to-head</h2>
        <span className="mono muted">
          {past.length} {past.length === 1 ? 'meeting' : 'meetings'}
        </span>
      </div>
      <table className="comparison">
        <thead>
          <tr>
            <th>Regulation model</th>
            <th>{home.code}</th>
            <th>{away.code}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Team ratings only</td>
            {f.baselineScores.map((v, i) => (
              <td key={i}>{fixed(v)}</td>
            ))}
          </tr>
          <tr>
            <td>With prior meetings</td>
            {f.scores.map((v, i) => (
              <td key={i}>{fixed(v)}</td>
            ))}
          </tr>
          <tr>
            <td>{match.lineup === 'report' ? 'With availability' : 'With selected lineup'}</td>
            {f.rotationScores.map((v, i) => (
              <td key={i}>{fixed(v)}</td>
            ))}
          </tr>
          {past.map((g) => (
            <tr key={g.gameId}>
              <td>
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={'https://www.espn.com/nba/boxscore/_/gameId/' + g.gameId}
                >
                  {gameDate(g.date + 'T12:00:00Z').split(',')[0]} · Final {g.ot ? g.ot + 'OT' : ''} ↗
                </a>
              </td>
              <td>{g.score}</td>
              <td>{g.against}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        {past.length
          ? 'The adjustment uses earlier scoring against this opponent. It did not improve average error in the rematch test.'
          : 'First meeting this season. The model uses team ratings, venue and estimated pace.'}
      </p>
      <a href="#results/backtest" className="text-link">
        View model backtest <Icon name="arrow" />
      </a>
    </section>
  );
}
