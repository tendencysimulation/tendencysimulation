import { useEffect, useImperativeHandle, useState, type Ref } from 'react';
import type { GraphicData } from './graphic';
import { Dialog, Icon } from './ui';
import { comma, fixed, mean, pct, type Matchup } from './stats';
import { gameDate } from './schedule';
import { ReportLink } from './availability';
import type { Availability } from './stats';
import './research.css';

const stats = ['pts', 'reb', 'ast'] as const;
type Estimate = {
  mae: number;
  naiveMae: number;
  coverage: number;
  conditionalMae: number;
  perAppearanceMae: number;
};
type Player = {
  id: string;
  name?: string;
  team: string;
  forecast: number[];
  actual: number[];
  played: boolean;
  low: number[];
  high: number[];
};
type AuditGame = {
  availability: Availability | null;
  gameId: string;
  home: string;
  away: string;
  date: string;
  homeWin: number;
  players: Player[];
  forecast: number[];
  actual: number[];
  low: number[];
  high: number[];
  seed: number;
  ot: number;
  missed: [string, string][];
};
type Report = {
  validation: Matchup['validation'];
  version: string;
  games: AuditGame[];
  playerNames: Record<string, string>;
  summary: {
    n: number;
    start: string;
    end: string;
    draws: number;
    mae: number;
    rmse: number;
    naiveMae: number;
    marginMae: number;
    naiveMarginMae: number;
    coverage: number;
    brier: number;
    baselineBrier: number;
    players: { n: number; dnp: number; missed: number; conditionalN: number } & Record<
      (typeof stats)[number],
      Estimate
    >;
  };
};
const dateLabel = (day: string) => gameDate(day + 'T12:00:00Z');
const scoreError = (g: AuditGame) => mean(g.forecast.map((v, i) => Math.abs(v - g.actual[i])));
const pair = (numbers: number[]) => numbers.map(fixed).join(' – ');

function GameDetail({
  game: g,
  names,
  close,
}: {
  game: AuditGame;
  names: Report['playerNames'];
  close: () => void;
}) {
  const [index, select] = useState(0);
  const keys = g.players[0].forecast.length === 4 ? [...stats, 'min'] : stats;
  return (
    <Dialog title={g.home + ' vs ' + g.away} onClose={close}>
      <article className="audit-detail">
        <p className="mono muted">
          {dateLabel(g.date)} · Seed {g.seed}
        </p>
        <h3>
          Projected {pair(g.forecast)} · Final {g.actual.join(' – ')}
        </h3>
        <p className="note">
          Middle 80% of team scores ·{' '}
          {[g.home, g.away]
            .map((t, i) => t + ' ' + fixed(g.low[i]) + '–' + fixed(g.high[i]))
            .join(' / ')}
        </p>
        <p className="note">
          <ReportLink report={g.availability} />
        </p>
        <div className="filters">
          {keys.map((stat, i) => (
            <button key={stat} aria-pressed={index === i} onClick={() => select(i)}>
              {stat.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Player</th>
                <th>Mean</th>
                <th>Actual</th>
                <th>Abs. error</th>
              </tr>
            </thead>
            <tbody>
              {g.players.map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.team} · {names[p.id] ?? p.name ?? p.id}
                  </td>
                  <td>
                    {g.availability?.teams[p.team]?.[p.id] === 'Out' ? 'Out' : fixed(p.forecast[index])}
                  </td>
                  <td>{p.played ? p.actual[index] : 'DNP'}</td>
                  <td>{fixed(Math.abs(p.actual[index] - p.forecast[index]))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="note">
          DNPs count as zero.{' '}
          {g.missed.length > 0 &&
            'No pregame team projection for ' +
              g.missed.map(([t, p]) => t + ' ' + names[p]).join(', ') +
              '.'}
        </p>
        <a
          className="text-link"
          target="_blank"
          rel="noreferrer"
          href={'https://www.espn.com/nba/boxscore/_/gameId/' + g.gameId}
        >
          ESPN box score <Icon name="expand" />
        </a>
      </article>
    </Dialog>
  );
}

function Calibration({ games }: { games: AuditGame[] }) {
  const bins = Array.from({ length: 5 }, (_, i) =>
    games.filter((g) => Math.min(4, Math.floor(g.homeWin * 5)) === i),
  );
  return (
    <section>
      <h2>Home win calibration</h2>
      <p className="note">
        Compare the average simulated home win rate with how often the home team won. Small groups are
        noisy.
      </p>
      <table className="audit-table">
        <thead>
          <tr>
            <th>Simulated</th>
            <th>Games</th>
            <th>Mean</th>
            <th>Actual</th>
          </tr>
        </thead>
        <tbody>
          {bins.map((group, i) => (
            <tr key={i}>
              <td>
                {20 * i}–{20 * (i + 1)}%
              </td>
              <td>{group.length}</td>
              <td>{group.length ? pct(mean(group.map((g) => g.homeWin))) : '—'}</td>
              <td>
                {group.length
                  ? pct(group.filter((g) => g.actual[0] > g.actual[1]).length / group.length)
                  : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function Backtest({ match, graphic }: { match: Matchup; graphic: Ref<GraphicData | null> }) {
  const [report, set] = useState<Report | null>();
  const [selected, inspect] = useState<AuditGame>();
  const [played, condition] = useState(false);
  const [team, filter] = useState('');
  useEffect(() => {
    const request = new AbortController();
    fetch('/api/validation', { signal: request.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data: Report = await r.json();
        if (data.version !== match.version) throw new Error();
        set(data);
      })
      .catch(() => {
        if (!request.signal.aborted) set(null);
      });
    return () => request.abort();
  }, [match.version]);
  useImperativeHandle<GraphicData | null, GraphicData | null>(graphic, () => {
    if (!report) return null;
    const s = report.summary;
    return {
      type: 'backtest',
      title: 'NBA backtest',
      subtitle: 'Absolute score error by game',
      value: s.mae.toFixed(2),
      label: 'Mean error per team',
      note:
        'Season average baseline · ' +
        s.naiveMae.toFixed(2) +
        ' pts / ' +
        comma(s.draws) +
        ' draws per game',
      values: report.games.map(scoreError),
      date: dateLabel(s.start) + ' – ' + dateLabel(s.end),
    };
  }, [report]);
  if (!report)
    return (
      <div className="wrap subpage">
        <p className="note">
          {report === null
            ? 'Backtest unavailable for this model version.'
            : 'Loading historical forecasts…'}
        </p>
        <a className="text-link" href="#results">
          Simulated games <Icon name="arrow" />
        </a>
      </div>
    );
  const { summary: s, games } = report;
  const v = report.validation;
  const teams = [...new Set(games.flatMap((g) => [g.home, g.away]))].sort();
  const shown = games.filter((g) => !team || g.home === team || g.away === team).reverse();
  return (
    <div className="wrap subpage audit">
      <div className="mono muted">
        Retrospective test / {dateLabel(s.start)} – {dateLabel(s.end)}
      </div>
      <h1>Model backtest</h1>
      <div className="tabs">
        <a href="#results">Simulated games</a>
        <a href="#results/recap">Dec 23 replay</a>
        <a className="active" href="#results/backtest">
          Model backtest
        </a>
      </div>
      <p className="note">
        Each forecast uses only earlier game dates. We replayed all {s.n} games in the test period with{' '}
        {comma(s.draws)} draws each, including overtime. These forecasts were reconstructed after the
        games. The simulator excluded only players listed Out. Two Houston reports were unavailable, so
        the model included that full inferred roster.
      </p>
      <div className="split audit-numbers">
        <div>
          <span className="mono">Score MAE</span>
          <b>{s.mae.toFixed(2)}</b>
        </div>
        <div>
          <span className="mono">Margin MAE</span>
          <b>{s.marginMae.toFixed(2)}</b>
        </div>
        <div>
          <span className="mono">Score RMSE</span>
          <b>{s.rmse.toFixed(2)}</b>
        </div>
        <div>
          <span className="mono">80% coverage</span>
          <b>{pct(s.coverage)}</b>
        </div>
      </div>
      <p className="note">
        The middle 80% of simulated scores contained {pct(s.coverage)} of actual team scores. MAE
        measures the average absolute miss in points. RMSE gives larger misses more weight.
      </p>
      <div className="columns audit-grid">
        <section>
          <h2>Team forecasts</h2>
          <p className="note">
            Lower is better. The baselines use each team’s earlier scoring average and the league’s prior
            home win rate.
          </p>
          <table className="audit-table">
            <thead>
              <tr>
                <th>Metric</th>
                <th>Model</th>
                <th>Baseline</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Score MAE</td>
                <td>{s.mae.toFixed(2)}</td>
                <td>{s.naiveMae.toFixed(2)}</td>
              </tr>
              <tr>
                <td>Margin MAE</td>
                <td>{s.marginMae.toFixed(2)}</td>
                <td>{s.naiveMarginMae.toFixed(2)}</td>
              </tr>
              <tr>
                <td>Home win Brier score</td>
                <td>{s.brier.toFixed(4)}</td>
                <td>{s.baselineBrier.toFixed(4)}</td>
              </tr>
            </tbody>
          </table>
          <p className="note">
            Brier score measures squared error between a win frequency and a 0 or 1 result. These tests
            include no market prices or betting returns.
          </p>
        </section>
        <Calibration games={games} />
      </div>
      <div className="columns audit-grid">
        <section>
          <h2>Player projections</h2>
          <div className="filters">
            <button aria-pressed={!played} onClick={() => condition(false)}>
              All forecasts
            </button>
            <button aria-pressed={played} onClick={() => condition(true)}>
              When playing
            </button>
          </div>
          <table className="audit-table">
            <thead>
              <tr>
                <th>MAE</th>
                <th>Model</th>
                <th>Baseline</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((k) => {
                const p = s.players[k];
                return (
                  <tr key={k}>
                    <td>{k.toUpperCase()}</td>
                    <td>{(played ? p.conditionalMae : p.mae).toFixed(2)}</td>
                    <td>{(played ? p.perAppearanceMae : p.naiveMae).toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="note">
            {played
              ? comma(s.players.conditionalN) +
                ' actual appearances with simulated minutes. Average among draws played versus earlier per-appearance average.'
              : comma(s.players.n) +
                ' player forecasts, including ' +
                comma(s.players.dnp) +
                ' DNPs scored as zero. Baseline uses prior team games since debut.'}{' '}
            {s.players.missed} appearances had no matching pregame forecast.
          </p>
        </section>
        <section>
          <h2>Do prior meetings help?</h2>
          <p className="note">
            Regulation score error per team, before simulating overtime. Both versions account for team
            strength, pace and venue.
          </p>
          <table className="audit-table">
            <thead>
              <tr>
                <th>Score MAE</th>
                <th>With H2H</th>
                <th>Without</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>All {v.n} games</td>
                <td>{v.mae.toFixed(2)}</td>
                <td>{v.baselineMae.toFixed(2)}</td>
              </tr>
              <tr>
                <td>{v.rematches} rematches</td>
                <td>{v.rematchMae.toFixed(2)}</td>
                <td>{v.rematchBaselineMae.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
          <p className="note">
            The explicit head-to-head adjustment{' '}
            {v.rematchMae >= v.rematchBaselineMae ? 'did not improve' : 'reduced'} average error on these
            rematches. This short test cannot establish a betting advantage.
          </p>
        </section>
      </div>
      <div className="row audit-heading">
        <h2>
          Game log <span className="mono muted">{shown.length}</span>
        </h2>
        <label className="select">
          <select
            aria-label="Filter backtest by team"
            value={team}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">All teams</option>
            {teams.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
          <Icon name="down" />
        </label>
      </div>
      <p className="note">Home team first. Select a game for player forecasts and actual results.</p>
      <div className="audit-log">
        <div className="audit-row mono muted">
          <span>Game</span>
          <span>Projected</span>
          <span>Final</span>
          <span>Home win</span>
          <span>MAE</span>
          <span />
        </div>
        {shown.map((g) => (
          <button className="audit-row" key={g.gameId} onClick={() => inspect(g)}>
            <span>
              <small>{g.date.slice(5).replace('-', '/')}</small>
              {g.home} – {g.away}
            </span>
            <span>{pair(g.forecast)}</span>
            <span>{g.actual.join(' – ')}</span>
            <span>{pct(g.homeWin)}</span>
            <span>{scoreError(g).toFixed(2)}</span>
            <Icon name="next" />
          </button>
        ))}
      </div>
      {selected && (
        <GameDetail game={selected} names={report.playerNames} close={() => inspect(undefined)} />
      )}
    </div>
  );
}
type RecapReport = {
  version: string;
  games: AuditGame[];
  summary: {
    n: number;
    draws: number;
    correct: number;
    mae: number;
    marginMae: number;
    brier: number;
    coverage: number;
    naiveMae: number;
    out: number;
    roster: number;
    appeared: number;
    unlistedDnp: number;
    matched: number;
    activeMae: number[];
    baselineMae: number[];
  };
};
export function Recap({ match, graphic }: { match: Matchup; graphic: Ref<GraphicData | null> }) {
  const [report, set] = useState<RecapReport | null>();
  const [selected, inspect] = useState<AuditGame>();
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/recap', { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data: RecapReport = await r.json();
        if (data.version !== match.version) throw new Error();
        set(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) set(null);
      });
    return () => controller.abort();
  }, [match.version]);
  useImperativeHandle<GraphicData | null, GraphicData | null>(graphic, () => {
    if (!report) return null;
    const { summary: s, games } = report;
    return {
      type: 'backtest',
      title: 'Dec 23 replay',
      subtitle: 'Absolute score error by game',
      date: 'Dec 23, 2026',
      values: games.map(scoreError),
      value: s.mae.toFixed(2),
      label: 'Mean error per team',
      note:
        'Season average baseline · ' +
        s.naiveMae.toFixed(2) +
        ' pts / ' +
        comma(s.draws) +
        ' draws per game',
    };
  }, [report]);
  if (!report)
    return (
      <div className="wrap subpage">
        <p className="note">
          {report === null
            ? 'Replay unavailable for this model version.'
            : 'Loading the December 23 replay…'}
        </p>
      </div>
    );
  const { summary: s, games } = report;
  return (
    <div className="wrap subpage audit recap">
      <div className="mono muted">December 23, 2026 / All 30 teams / Pregame reconstruction</div>
      <h1>Simulations vs finals</h1>
      <div className="tabs">
        <a href="#results">Simulated games</a>
        <a className="active" href="#results/recap">
          Dec 23 replay
        </a>
        <a href="#results/backtest">Model backtest</a>
      </div>
      <p className="note">
        Replayed after the games using stats through Dec 22 and the NBA reports issued 15 minutes before
        tipoff. Each game uses {comma(s.draws)} simulations with seed 42. The Dec 23 finals enter the
        model only for later dates.
      </p>
      <div className="split audit-numbers">
        <div>
          <span className="mono">Winners correct</span>
          <b>
            {s.correct} / {s.n}
          </b>
        </div>
        <div>
          <span className="mono">Score MAE</span>
          <b>{s.mae.toFixed(2)}</b>
        </div>
        <div>
          <span className="mono">Baseline MAE</span>
          <b>{s.naiveMae.toFixed(2)}</b>
        </div>
        <div>
          <span className="mono">80% coverage</span>
          <b>{pct(s.coverage)}</b>
        </div>
      </div>
      <p className="note">
        MAE is the average absolute error per team in points. The baseline uses each team’s earlier
        scoring average. The simulated winner is the team that won more than half the draws.
      </p>
      <div className="row audit-heading">
        <h2>
          Game log <span className="mono muted">{games.length}</span>
        </h2>
        <span className="mono muted">Home first</span>
      </div>
      <p className="note">
        Select a game to compare player projections with recorded points, rebounds, assists and minutes.
      </p>
      <div className="audit-log">
        <div className="audit-row mono muted">
          <span>Game</span>
          <span>Simulated</span>
          <span>Final</span>
          <span>Home win</span>
          <span>MAE</span>
          <span />
        </div>
        {games.map((g) => (
          <button className="audit-row" key={g.gameId} onClick={() => inspect(g)}>
            <span>
              {g.home} – {g.away}
              {g.ot ? ' OT' : ''}
            </span>
            <span>{pair(g.forecast)}</span>
            <span>{g.actual.join(' – ')}</span>
            <span>{pct(g.homeWin)}</span>
            <span>{scoreError(g).toFixed(2)}</span>
            <Icon name="next" />
          </button>
        ))}
      </div>
      <div className="columns audit-grid">
        <section>
          <h2>Player error</h2>
          <table className="audit-table">
            <thead>
              <tr>
                <th>MAE</th>
                <th>Simulated</th>
                <th>Season avg.</th>
              </tr>
            </thead>
            <tbody>
              {['Points', 'Rebounds', 'Assists', 'Minutes'].map((label, i) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td>{s.activeMae[i].toFixed(2)}</td>
                  <td>{s.baselineMae[i].toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">
            {s.matched} of {s.appeared} actual appearances had a season average before tipoff. This
            comparison uses those appearances only.
          </p>
        </section>
        <section>
          <h2>Rotation check</h2>
          <p className="note">
            Of {s.roster} players, {s.out} were listed Out and received zero minutes. All{' '}
            {s.roster - s.out} others played in every simulation. In the actual games, {s.unlistedDnp} of
            those players sat.
          </p>
          <p className="note">
            This rule can spread minutes too thinly. A single night is a small sample. The longer test
            covers earlier games.
          </p>
          <a className="text-link" href="#results/backtest">
            Review the 95-game backtest <Icon name="arrow" />
          </a>
        </section>
      </div>
      {selected && <GameDetail game={selected} names={{}} close={() => inspect(undefined)} />}
    </div>
  );
}
