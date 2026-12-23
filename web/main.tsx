import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import '@fontsource-variable/inter/wght.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './style.css';
import {
  fixed,
  pct,
  comma,
  matchupSummary,
  mean,
  describe,
  valid,
  type Batch,
  type Matchup,
  type Run,
} from './stats';
import { Icon, Mark, Method, Share } from './ui';
import { Hero, Overview, randomSeed } from './matchup';
import { Players } from './players';
import { Results, Simulations } from './runs';
import { animationLimit, checkBatch, pacing, readGames, type Snapshot } from './simulation';
import { LiveSimulation } from './live';
import type { GraphicData } from './graphic';

import { Schedule, type Slate, type Fixture, today, gameKey, gameDate, nickname } from './schedule';

const query = new URLSearchParams(location.search);
const requested = query.get('day') ?? '';
const day =
  /^\d{4}-\d{2}-\d{2}$/.test(requested) && Number.isFinite(Date.parse(requested)) ? requested : today();
const demo = query.get('demo') === '1';
const start = query.get('start') ?? '';
const calendar = new URLSearchParams({ day });
if (/^\d{4}-\d{2}-\d{2}$/.test(start) && Number.isFinite(Date.parse(start)))
  calendar.set('start', start);
function saved(key: string): Run[] {
  try {
    const current = localStorage.getItem(key);
    const raw = current ?? localStorage.getItem(key.replace('demo-4', 'demo-3'));
    const runs: Run[] = JSON.parse(raw ?? '[]')
      .filter(valid)
      .slice(0, 8);
    return current === null ? runs.map((run) => ({ ...run, legacy: true })) : runs;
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
  const [slate, set] = useState<Slate | null>();
  useEffect(() => {
    if (!demo)
      get<Slate>('schedule?' + calendar)
        .then(set)
        .catch(() => set(null));
  }, []);
  if (!demo && slate === undefined) return <div className="loading mono">Loading NBA schedule…</div>;
  const game = query.has('game')
    ? slate?.games.find((g) => gameKey(g) === query.get('game'))
    : (slate?.games.find((g) => [g.home, g.away].includes('LAL')) ?? slate?.games[0]);
  if (!demo && !game)
    return (
      <>
        <header>
          <div className="wrap row idle-header">
            <Mark />
            <span className="mono">NBA schedule</span>
          </div>
        </header>
        {query.has('game') && !!slate?.games.length && (
          <div role="alert" className="error">
            That matchup isn’t listed for this date. Choose a game below.
          </div>
        )}
        <Schedule slate={slate ?? null} day={day} />
      </>
    );
  return <Workspace slate={slate ?? null} game={game} />;
}

function Workspace({ slate, game }: { slate: Slate | null; game?: Fixture }) {
  const key = 'tendency.demo-4.' + (game ? day + gameKey(game) : 'example');
  const teams = game ? '?home=' + game.home + '&away=' + game.away : '';
  const [route, to] = useState(location.hash.slice(1));
  const [match, init] = useState<Matchup>();
  const [batch, display] = useState<Batch>();
  const [recent, save] = useState(() => saved(key));
  const [count, setCount] = useState(recent[0]?.count ?? 10000);
  const [pending, busy] = useState(false);
  const [progress, show] = useState<Snapshot>();
  const active = useRef<AbortController | null>(null);
  const [error, report] = useState(false);
  const [done, notify] = useState('');
  const [method, info] = useState(false);
  const [options, share] = useState<GraphicData[]>([]);
  const profileGraphic = useRef<GraphicData | null>(null);
  const [page, id, mode] = route.split('/');
  const current = tabs.includes(page) ? page : demo ? 'matchup' : 'schedule';
  const previous = recent[0] ?? { count: 10000, seed: 42 };
  async function replay(r: Run, initial = false) {
    if (active.current) return;
    const animation = new AbortController();
    active.current = animation;
    const started = performance.now();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const animate = !initial && !r.legacy && !reduced.matches && !document.hidden;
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
      if (r.legacy) params.set('legacy', 'true');
      if (animate) params.set('stream', 'true');
      const path = 'simulate/' + r.count + '/' + r.seed + '?' + params;
      const m = match ?? (await get<Matchup>('matchup' + (game ? teams + '&day=' + day : '')));
      init(m);
      const b = animate
        ? await readGames(
            await fetch('/api/' + path, { signal: AbortSignal.timeout(30000) }),
            r,
            m,
            pacing(started, r, animation.signal, show),
          )
        : await get<Batch>(path);
      checkBatch(b, r, m);
      if (b.count !== r.count) throw new Error('Incomplete simulation');
      display(b);
      const runs = [
        r,
        ...recent.filter((x) => x.seed !== r.seed || x.count !== r.count || !!x.legacy !== !!r.legacy),
      ].slice(0, 8);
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
  const controls = {
    count,
    setCount,
    pending,
    run: (seed = randomSeed()) => {
      if (current === 'schedule') location.hash = 'matchup';
      replay({ count, seed });
    },
  };
  async function exportMenu() {
    const data = match && batch ? { match, batch } : await replay(previous, true);
    if (data) openGraphics(data.match, data.batch);
  }
  function openGraphics(match: Matchup, batch: Batch) {
    const { rate, scores, margin } = matchupSummary(batch);
    const date = gameDate(match.tipoff);
    const [home, away] = match.teams;
    const players = match.teams.flatMap((team, t) =>
      team.players.map((pl, p): GraphicData => {
        const values = batch.teams[t].players[p].pts;
        const { low, high } = describe(values);
        return {
          title: pl.name,
          subtitle: 'Points vs ' + match.teams[1 - t].code,
          values,
          label: 'Mean points',
          value: fixed(mean(values)),
          type: 'projection',
          date,
          note: '10th–90th percentile · ' + fixed(low) + '–' + fixed(high) + ' PTS',
        };
      }),
    );
    const selected = profileGraphic.current;
    share([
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
    ]);
  }
  return (
    <>
      <header>
        <div className="wrap header-row">
          <Mark />
          <nav>
            {tabs.map((t) => (
              <a
                key={t}
                href={t === 'schedule' && demo ? './' : '#' + t}
                aria-current={current === t ? 'page' : undefined}
              >
                {t[0].toUpperCase() + t.slice(1)}
              </a>
            ))}
          </nav>
          <div className="utilities">
            <button className="data" onClick={() => info(true)}>
              <i />
              Demo model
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
      {error && (
        <div role="alert" className="error">
          Couldn’t load this simulation. {batch ? 'The previous batch is still displayed. ' : ''}
          <button className="text-link" onClick={() => replay(previous, true)}>
            Reload saved batch
          </button>
        </div>
      )}
      <main aria-busy={pending}>
        {current === 'schedule' && game && slate ? (
          <Hero game={game} names={slate.names} controls={controls} />
        ) : match && batch ? (
          current === 'players' ? (
            <Players
              {...{ match, batch, id, share, profileGraphic }}
              projected={mode === 'projection'}
            />
          ) : current === 'simulations' ? (
            <Simulations {...{ match, batch, recent, controls, replay }} />
          ) : current === 'results' ? (
            <Results key={batch.count + ':' + batch.seed} {...{ match, batch }} />
          ) : (
            <Overview {...{ match, batch, controls }} />
          )
        ) : pending ? (
          <div className="loading mono">Computing matchup…</div>
        ) : null}
        {current === 'schedule' && <Schedule slate={slate} day={day} />}
      </main>
      <footer>
        <div className="wrap row">
          <span className="mono">Dec 23, 2026 NBA rosters · Synthetic stats</span>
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
      {progress && match && (
        <LiveSimulation
          match={match}
          progress={progress}
          count={count}
          skip={() => {
            active.current?.abort();
            show(undefined);
          }}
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
  </>
);
