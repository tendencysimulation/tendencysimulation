import { Parlay, emptyTicket } from './parlay';
import { useSlate } from './useSlate';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import '@fontsource-variable/inter/wght.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './style.css';
import {
  fixed,
  choice,
  runKey,
  lineupKey,
  scenario,
  type LineupChoice,
  pct,
  comma,
  matchupSummary,
  series,
  mean,
  describe,
  valid,
  type Batch,
  type Matchup,
  type Run,
} from './stats';
import { Icon, Mark, Method, Share } from './ui';
import { Hero, Overview, randomSeed, type Replay } from './matchup';
import { LineupPicker } from './lineupPicker';
import { Players } from './players';
import { Results, Simulations } from './runs';
import { animationLimit, checkBatch, pacing, readGames, type Snapshot } from './simulation';
import { LiveSimulation } from './live';
import type { GraphicData } from './graphic';

import { Backtest, Recap } from './backtest';
import {
  Schedule,
  snapshotDate,
  type Slate,
  type Fixture,
  today,
  gameKey,
  gameDate,
  nickname,
} from './schedule';

const query = new URLSearchParams(location.search);
const requested = query.get('day') ?? '';
const day =
  /^\d{4}-\d{2}-\d{2}$/.test(requested) && Number.isFinite(Date.parse(requested)) ? requested : today();
const start = query.get('start') ?? '';
const calendar = new URLSearchParams({ day });
if (start >= snapshotDate && /^\d{4}-\d{2}-\d{2}$/.test(start) && Number.isFinite(Date.parse(start)))
  calendar.set('start', start);
function saved(key: string): Run[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]')
      .filter(valid)
      .slice(0, 8);
  } catch {
    return [];
  }
}
async function get<T>(path: string): Promise<T> {
  const response = await fetch('/api/' + path, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('API unavailable');
  return await response.json();
}
const tabs = ['schedule', 'matchup', 'players', 'simulations', 'results'];
function App() {
  const slate = useSlate(day, calendar, !requested);
  const [cover, setCover] = useState<Replay>();
  const ready = !!slate;
  useEffect(() => {
    if (ready && day === '2026-12-24')
      get<{ games: Replay[] }>('recap')
        .then((d) => setCover(d.games.find((g) => g.home === 'LAL')))
        .catch(() => setCover(undefined));
  }, [ready]);

  if (slate === undefined) return <div className="loading mono">Loading NBA schedule…</div>;
  const available = slate?.games.filter((g) => g.state !== 'cancelled' && g.state !== 'postponed');
  const game = query.has('game')
    ? available?.find((g) => gameKey(g) === query.get('game'))
    : (available?.find((g) => [g.home, g.away].includes('LAL')) ?? available?.[0]);
  if (slate && cover && !slate.games.length && !query.has('game')) {
    return (
      <Workspace
        slate={slate}
        game={{
          home: cover.home,
          away: cover.away,
          tipoff: cover.availability.tipoff,
          reportTime: cover.availability.asOf,
          venue: '',
        }}
        cover={cover}
      />
    );
  }
  if (!slate || !game)
    return (
      <>
        <header>
          <div className="wrap row idle-header">
            <Mark />
            <span className="mono">NBA schedule</span>
          </div>
        </header>
        {day < snapshotDate && (
          <p className="wrap note">
            Forecasts start December 23. Earlier games are included in the season data.
          </p>
        )}
        {query.has('game') && !!slate?.games.length && (
          <div role="alert" className="error">
            That matchup isn’t listed for this date. Choose a game below.
          </div>
        )}
        <Schedule slate={slate ?? null} day={day} />
      </>
    );
  return (
    <Workspace
      key={gameKey(game)}
      slate={slate}
      game={{ ...game, reportTime: slate.reportTimes[gameKey(game)] }}
    />
  );
}

function Workspace({ slate, game, cover }: { slate: Slate; game: Fixture; cover?: Replay }) {
  const analysisDay = cover?.date ?? day;
  const key =
    'tendency.all-listed.' +
    slate.version +
    '.' +
    analysisDay +
    gameKey(game) +
    '.' +
    (cover ? '2026-12-22' : slate.dataRevision) +
    '.' +
    (game.reportTime ?? 'pending');
  const teams = '?home=' + game.home + '&away=' + game.away;
  const [ticket, setTicket] = useState(emptyTicket);
  const [route, to] = useState(location.hash.slice(1));
  const [match, init] = useState<Matchup>();
  const [picker, edit] = useState<{ match: Matchup; seed: number }>();
  const [loadingLineups, loading] = useState(false);
  const [lineupError, setLineupError] = useState(false);
  const [batch, display] = useState<Batch>();
  const [recent, save] = useState(() => saved(key));
  useEffect(() => save(saved(key)), [key]);
  const [count, setCount] = useState(recent[0]?.count ?? 10000);
  const [pending, busy] = useState(false);
  const [progress, show] = useState<{ match: Matchup; frame: Snapshot }>();
  const active = useRef<AbortController | null>(null);
  const [error, report] = useState(false);
  const [done, notify] = useState('');
  const [method, info] = useState(false);
  const [options, share] = useState<GraphicData[]>([]);
  const profileGraphic = useRef<GraphicData | null>(null);
  const [page, id, mode, sample] = route.split('/');
  const current = tabs.includes(page) ? page : 'schedule';
  const previous = recent[0] ?? { count: 10000, seed: 42 };
  const currentChoice = choice(batch);
  async function openLineups(seed = batch?.seed ?? randomSeed()) {
    if (active.current || loadingLineups) return;
    loading(true);
    setLineupError(false);
    try {
      const roster =
        match &&
        match.dataRevision === slate.dataRevision &&
        (match.availability?.asOf ?? null) === (game.reportTime ?? null)
          ? match
          : await get<Matchup>('matchup' + teams + '&day=' + analysisDay);
      if (!roster.lineup) throw new Error('Lineup API unavailable');
      edit({ match: roster, seed });
    } catch {
      setLineupError(true);
    } finally {
      loading(false);
    }
  }
  async function replay(r: Run, initial = false) {
    if (active.current) return;
    const animation = new AbortController();
    active.current = animation;
    const started = performance.now();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const animate = !initial && !reduced.matches && !document.hidden;
    const skip = () => {
      animation.abort();
      show(undefined);
    };
    const deadline = window.setTimeout(skip, animationLimit);
    document.addEventListener('visibilitychange', skip);
    reduced.addEventListener('change', skip);
    busy(true);
    report(false);
    notify('');
    setCount(r.count);
    try {
      const params = new URLSearchParams(teams);
      params.set('day', analysisDay);
      if (r.lineup && r.lineup !== 'report') params.set('lineup', r.lineup);
      if (r.lineup === 'custom' && r.out?.length) params.set('out', r.out.join(','));
      const matchupPath = 'matchup?' + params;
      if (animate) params.set('stream', 'true');
      const path = 'simulate/' + r.count + '/' + r.seed + '?' + params;
      const m =
        (analysisDay === snapshotDate && match && lineupKey(match) === lineupKey(r) ? match : null) ??
        (await get<Matchup>(matchupPath));
      if (lineupKey(m) !== lineupKey(r)) throw new Error('Lineup changed');
      if (m.version !== slate.version) throw new Error('Snapshot changed');
      if (
        (!cover && m.dataRevision !== slate.dataRevision) ||
        (m.availability?.asOf ?? null) !== (game.reportTime ?? null)
      ) {
        // A new report changes the rotation and invalidates the previous run keys.
        location.reload();
        return;
      }
      const b = animate
        ? await readGames(
            await fetch('/api/' + path, { signal: AbortSignal.timeout(30000) }),
            r,
            m,
            pacing(started, r, animation.signal, (frame) => show({ match: m, frame })),
          )
        : await get<Batch>(path);
      checkBatch(b, r, m);
      if (b.count !== r.count) throw new Error('Incomplete simulation');
      init(m);
      display(b);
      const runs = [r, ...recent.filter((x) => runKey(x) !== runKey(r))].slice(0, 8);
      save(runs);
      try {
        localStorage.setItem(key, JSON.stringify(runs));
      } catch {
        /* Replay remains available this session. */
      }
      if (!initial) notify(comma(r.count) + ' simulations complete · Seed ' + r.seed);
      return { match: m, batch: b };
    } catch {
      report(true);
    } finally {
      clearTimeout(deadline);
      document.removeEventListener('visibilitychange', skip);
      reduced.removeEventListener('change', skip);
      show(undefined);
      active.current = null;
      busy(false);
    }
  }
  useEffect(() => {
    // Calendar browsing needs only the fixture data. Entering an analysis tab
    // restores the last run, while an explicit Simulate link starts a new one.
    if (current === 'schedule' || batch || active.current) return;
    const url = new URL(location.href);
    if (current === 'matchup' && url.searchParams.get('run') === '1') {
      url.searchParams.delete('run');
      history.replaceState(null, '', url);
      replay({ count, seed: randomSeed() });
    } else {
      replay(previous, true);
    }
  }, [current]);
  useEffect(() => {
    const navigate = () => {
      to(location.hash.slice(1));
      window.scrollTo(0, 0);
      notify('');
    };
    window.addEventListener('hashchange', navigate);
    return () => {
      active.current?.abort();
      window.removeEventListener('hashchange', navigate);
    };
  }, []);
  useEffect(() => {
    if (done) {
      const timer = setTimeout(() => notify(''), 3600);
      return () => clearTimeout(timer);
    }
  }, [done]);
  function startRun(seed: number, lineup: LineupChoice) {
    edit(undefined);
    if (current === 'schedule') location.hash = 'matchup';
    replay({ count, seed, ...lineup });
  }
  const controls = {
    count,
    setCount,
    pending: pending || loadingLineups,
    openLineups,
    loadingLineups,
    lineupLabel: scenario(currentChoice),
    run: (seed = randomSeed()) => startRun(seed, currentChoice),
  };
  async function exportMenu() {
    const data = match && batch ? { match, batch } : await replay(previous, true);
    if (data) openGraphics(data.match, data.batch);
  }
  function shareGraphics(data: GraphicData[], source = match) {
    const name = source && scenario(source);
    share(
      data.map((d) =>
        name && (d.type === 'matchup' || d.type === 'projection')
          ? { ...d, subtitle: d.subtitle + ' · Hypothetical · ' + name }
          : d,
      ),
    );
  }
  function openGraphics(match: Matchup, batch: Batch) {
    const { rate, scores, margin } = matchupSummary(batch);
    const date = gameDate(match.tipoff);
    const [home, away] = match.teams;
    const players = match.teams.flatMap((team, t) =>
      team.players.flatMap((pl, p): GraphicData[] => {
        const values = series(batch.teams[t].players[p], 'pts', true);
        if (!values.some((v) => v > 0)) return [];
        const { low, high } = describe(values);
        return [
          {
            title: pl.name,
            subtitle:
              'Points · vs ' +
              match.teams[1 - t].code +
              (pl.games.length ? ' · Simulation' : ' · Reserve estimate'),
            values,
            label: 'Mean points',
            value: fixed(mean(values)),
            type: 'projection',
            date,
            note: '10th–90th percentile · ' + fixed(low) + '–' + fixed(high) + ' PTS',
          },
        ];
      }),
    );
    const selected = profileGraphic.current;
    shareGraphics(
      [
        ...(selected ? [selected] : []),
        {
          title: nickname(home.name) + ' vs ' + nickname(away.name),
          subtitle: 'Final margin · ' + home.code + ' − ' + away.code,
          type: 'matchup',
          date,
          values: margin,
          label: nickname(home.name) + ' win rate',
          value: pct(rate),
          note:
            'Mean score · ' +
            home.code +
            ' ' +
            fixed(scores[0]) +
            ' / ' +
            away.code +
            ' ' +
            fixed(scores[1]),
        },
        ...players.filter(
          (p) =>
            !selected ||
            p.title !== selected.title ||
            selected.type !== 'projection' ||
            p.subtitle !== selected.subtitle,
        ),
      ],
      match,
    );
  }
  return (
    <>
      <header>
        <div className="wrap header-row">
          <Mark />
          <nav>
            {tabs.map((t) => (
              <a key={t} href={'#' + t} aria-current={current === t ? 'page' : undefined}>
                {t[0].toUpperCase() + t.slice(1)}
              </a>
            ))}
          </nav>
          <div className="utilities">
            <button className="data" onClick={() => info(true)}>
              <i />
              Model notes
            </button>
            <button
              className="export"
              aria-label="Export graphic"
              disabled={pending}
              onClick={exportMenu}
            >
              <Icon name="export" size={17} />
              <span>Export</span>
            </button>
          </div>
        </div>
      </header>
      {lineupError && (
        <div role="alert" className="error">
          Couldn’t load the rosters.{' '}
          <button className="text-link" onClick={() => openLineups()}>
            Try again
          </button>
        </div>
      )}
      {error && (
        <div role="alert" className="error">
          Couldn’t load this simulation. {batch ? 'The previous batch is still displayed. ' : ''}
          <button className="text-link" onClick={() => replay(previous, true)}>
            Reload saved batch
          </button>
        </div>
      )}
      <main aria-busy={pending}>
        {match &&
          batch &&
          scenario(match) &&
          !(current === 'results' && (id === 'recap' || id === 'backtest')) && (
            <div className="wrap scenario-strip" role="status">
              <span>
                <b>Hypothetical · {scenario(match)}</b>
                {match.out.length
                  ? ' · Sitting out: ' +
                    match.teams
                      .flatMap((t) =>
                        t.players.filter((p) => match.out.includes(p.id)).map((p) => p.name),
                      )
                      .join(', ')
                  : ' · All players included'}
              </span>
              <button
                className="text-link"
                disabled={controls.pending}
                onClick={() => startRun(batch.seed, choice())}
              >
                Use injury report
              </button>
            </div>
          )}
        {current !== 'schedule' &&
          !cover &&
          match &&
          batch &&
          (match.dataRevision !== slate.dataRevision ||
            (match.availability?.asOf ?? null) !== (game.reportTime ?? null)) && (
            <div className="wrap note new-data" role="status">
              Pregame inputs have changed. This batch uses the earlier snapshot.{' '}
              <button
                className="text-link"
                disabled={pending}
                onClick={() => replay({ seed: batch.seed, count: batch.count, ...currentChoice })}
              >
                Rerun with updates <Icon name="arrow" />
              </button>
            </div>
          )}
        {current === 'schedule' ? (
          <Hero
            game={game}
            names={slate.names}
            controls={controls}
            cover={cover}
            slate={slate}
            latestStats={slate.latestStats}
            liveGame={game}
          />
        ) : match && batch ? (
          current === 'players' ? (
            <Players
              {...{ match, batch, id, share: shareGraphics, profileGraphic }}
              projected={mode === 'projection'}
              initialSample={mode === 'history' ? sample : undefined}
            />
          ) : current === 'simulations' ? (
            <Simulations {...{ match, batch, recent, controls, replay }} />
          ) : current === 'results' ? (
            id === 'recap' ? (
              <Recap match={match} graphic={profileGraphic} />
            ) : id === 'backtest' ? (
              <Backtest match={match} graphic={profileGraphic} />
            ) : (
              <Results key={runKey(batch)} {...{ match, batch }} />
            )
          ) : (
            <Overview
              parlay={
                id === 'parlay' ? (
                  <Parlay match={match} batch={batch} ticket={ticket} save={setTicket} />
                ) : undefined
              }
              {...{ match, batch, controls }}
              liveGame={cover ? undefined : game}
              latestStats={slate.latestStats}
              slate={cover ? undefined : slate}
            />
          )
        ) : pending ? (
          <div className="loading mono">Computing matchup…</div>
        ) : null}
        {current === 'schedule' && <Schedule slate={slate} day={day} />}
      </main>
      <footer>
        <div className="wrap row">
          <span className="mono">
            <a
              href="https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_nba_player_boxscores"
              target="_blank"
              rel="noreferrer"
            >
              ESPN via SportsDataverse ↗
            </a>{' '}
            ·{' '}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
              CC BY 4.0
            </a>
          </span>
          <button className="text-link" onClick={() => info(true)}>
            Methodology <Icon name="expand" />
          </button>
        </div>
      </footer>
      {done && (
        <div className="toast" role="status">
          {done}
        </div>
      )}
      {progress && (
        <LiveSimulation
          match={progress.match}
          progress={progress.frame}
          count={count}
          skip={() => {
            active.current?.abort();
            show(undefined);
          }}
        />
      )}
      {picker && (
        <LineupPicker
          match={picker.match}
          initial={currentChoice}
          count={count}
          close={() => edit(undefined)}
          run={(selection) => startRun(picker.seed, selection)}
        />
      )}
      {method && <Method close={() => info(false)} />}
      {options.length > 0 && <Share options={options} close={() => share([])} />}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <Analytics />
  </>,
);
