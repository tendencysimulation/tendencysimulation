import { useState } from 'react';
import { Icon } from './ui';
import './scores.css';

export type Fixture = {
  reportTime?: string | null;
  gameId?: string;
  state?: 'scheduled' | 'live' | 'final' | 'postponed' | 'delayed' | 'cancelled';
  detail?: string;
  homeScore?: number | null;
  awayScore?: number | null;
  home: string;
  away: string;
  tipoff: string;
  venue: string;
};
type Day = {
  date: string;
  feedState?: 'current' | 'cached' | 'saved' | 'offline';
  disconnected?: boolean;
  source: string;
  url: string;
  asOf: string;
  games: Fixture[];
};
export type Slate = Day & {
  dataRevision: string;
  latestStats: string;
  statsPending: boolean;
  refreshSeconds: number;
  reportTimes: Record<string, string | null>;
  version: string;
  names: Record<string, string>;
  week: (Day | { date: string; games: null })[];
};
const zone = 'America/New_York';
export const snapshotDate = '2026-12-23';
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(new Date());
export const tipTime = (value: string) =>
  value
    ? new Date(value).toLocaleTimeString('en-US', {
        timeZone: zone,
        hour: 'numeric',
        minute: '2-digit',
      }) + ' ET'
    : 'Time TBD';
export const gameDate = (value: string) =>
  value
    ? new Date(value).toLocaleDateString('en-US', {
        timeZone: zone,
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'Time TBD';
export const nickname = (name: string) =>
  name.endsWith('Trail Blazers') ? 'Trail Blazers' : name.split(' ').at(-1)!;
export const gameKey = (g: Fixture) => g.home + '-' + g.away;
const dateLink = (day: string, start: string) =>
  '?day=' + day + (day !== start ? '&start=' + start : '');
const dateLabel = (day: string, weekday: 'short' | 'long' = 'short') =>
  new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', {
    timeZone: zone,
    weekday,
    month: 'short',
    day: 'numeric',
  });

export function gameStatus(game: Fixture, listing?: Day) {
  if (!game.state || game.state === 'scheduled') return '';
  if (game.state === 'live') {
    const active = !listing?.disconnected && listing?.feedState === 'current';
    const label = active ? 'Live' : 'Last score';
    return game.detail ? label + ' · ' + game.detail : label;
  }
  return game.detail || game.state[0].toUpperCase() + game.state.slice(1);
}

export const hasScore = (g: Fixture) =>
  (g.state === 'live' || g.state === 'final') &&
  Number.isInteger(g.homeScore) &&
  Number.isInteger(g.awayScore);

function Games({ listing, slate }: { listing: Day; slate: Slate }) {
  const { names } = slate;
  return (
    <div className="game-list">
      {listing.games.map((g) => {
        const label = gameStatus(g, listing);
        const scored = hasScore(g);
        const disabled = g.state === 'postponed' || g.state === 'cancelled';
        const title = names[g.away] + ' at ' + names[g.home];
        const status =
          (label ? ', ' + label : '') + (scored ? ', ' + g.awayScore + ' to ' + g.homeScore : '');
        const contents = (
          <>
            <span className="fixture-clock">
              {label && <strong className="mono">{label}</strong>}
              {(!disabled || !g.tipoff) && (
                <time dateTime={g.tipoff || undefined}>{tipTime(g.tipoff)}</time>
              )}
            </span>
            {scored ? (
              <div className="fixture-scores">
                <div>
                  {nickname(names[g.away])}
                  <b>{g.awayScore}</b>
                </div>
                <div>
                  {nickname(names[g.home])}
                  <b>{g.homeScore}</b>
                </div>
              </div>
            ) : (
              <div>
                {nickname(names[g.away])} <span>@</span> {nickname(names[g.home])}
              </div>
            )}
          </>
        );
        if (disabled)
          return (
            <div className="fixture-link unavailable" data-state={g.state} key={gameKey(g)}>
              {contents}
            </div>
          );
        return (
          <a
            key={gameKey(g)}
            href={dateLink(listing.date, slate.week[0].date) + '&game=' + gameKey(g) + '&run=1#matchup'}
            className="fixture-link"
            data-state={g.state}
            data-current={listing.feedState === 'current' && !listing.disconnected}
            aria-label={`Simulate ${title}, ${tipTime(g.tipoff)}, ${dateLabel(listing.date)}${status}`}
          >
            {contents}
            <span className="open-sim">
              {g.state === 'final' ? 'Replay' : 'Simulate'}
              <Icon name="expand" />
            </span>
          </a>
        );
      })}
    </div>
  );
}

export function Source({ listing }: { listing: Day }) {
  const state = listing.disconnected
    ? 'Disconnected · Cached'
    : listing.feedState === 'cached'
      ? 'Cached'
      : listing.feedState === 'offline'
        ? 'Offline'
        : listing.feedState === 'saved'
          ? 'Saved'
          : '';
  const updated = listing.asOf && Number.isFinite(Date.parse(listing.asOf));
  return (
    <span className="score-source">
      {state && <strong>{state} · </strong>}
      <a href={listing.url} target="_blank" rel="noreferrer">
        {listing.source} ↗
      </a>
      {updated && (
        <time dateTime={listing.asOf}>
          {' · ' + gameDate(listing.asOf).split(',')[0] + ' · ' + tipTime(listing.asOf)}
        </time>
      )}
    </span>
  );
}

export function Schedule({ slate, day }: { slate: Slate | null; day: string }) {
  const date = new Date(day + 'T12:00:00Z');
  function offset(n: number) {
    return new Date(date.getTime() + n * 86400000).toISOString().slice(0, 10);
  }
  const now = today();
  const current = day === now;
  const [expanded, expand] = useState(() => history.state?.fullWeek === true);
  const week = slate?.week ?? [];
  const fullWeek = expanded && !!slate;
  const start = week[0]?.date ?? day;
  const end = week.at(-1)?.date ?? day;
  const link = (d: string) => dateLink(d, d < start || d > end ? d : start);
  const games = slate?.games;
  const next = week.find((d) => d.date > day && d.games?.length);
  function toggleWeek() {
    history.replaceState({ ...history.state, fullWeek: !expanded }, '');
    expand(!expanded);
  }
  return (
    <section className="wrap schedule">
      <div className="row schedule-heading">
        <div className="schedule-title">
          <h2>
            {fullWeek ? 'Week ahead' : current ? 'Today’s games' : 'NBA schedule'}
            {games && (
              <span>
                {fullWeek ? week.reduce((sum, d) => sum + (d.games?.length ?? 0), 0) : games.length}
              </span>
            )}
          </h2>
          {slate && (
            <button className="text-link week-toggle" aria-expanded={expanded} onClick={toggleWeek}>
              {expanded ? 'Single day' : 'Full week'} <Icon name="down" size={14} />
            </button>
          )}
        </div>
        <div className="calendar">
          {!current && (
            <a className="text-link" href="./">
              Today
            </a>
          )}
          <a
            className="icon"
            aria-disabled={day <= snapshotDate}
            href={day > snapshotDate ? link(offset(-1)) : undefined}
            aria-label="Previous day"
          >
            <Icon name="prev" />
          </a>
          <label className="date-control mono">
            {date.toLocaleDateString('en-US', {
              timeZone: zone,
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
            <input
              aria-label="Schedule date"
              type="date"
              value={day}
              min={snapshotDate}
              onChange={(e) => {
                if (e.target.value && e.target.value.length === 10) location.href = link(e.target.value);
              }}
            />
          </label>
          <a className="icon" href={link(offset(1))} aria-label="Next day">
            <Icon name="next" />
          </a>
        </div>
      </div>
      {slate && (
        <div className="week-strip" role="group" aria-label="Schedule through next week">
          {week.map((d) => {
            const n = d.games?.length;
            const count = n === undefined ? 'Unavailable' : n === 1 ? '1 game' : n + ' games';
            return (
              <a
                key={d.date}
                href={link(d.date)}
                aria-label={dateLabel(d.date, 'long') + ', ' + count}
                aria-current={!expanded && d.date === day ? 'date' : undefined}
              >
                <time dateTime={d.date}>
                  {d.date === now ? 'Today' : dateLabel(d.date).split(',')[0]}
                  <b>{d.date.slice(8)}</b>
                </time>
                <span>{count}</span>
              </a>
            );
          })}
        </div>
      )}
      {fullWeek ? (
        <div className="week-games">
          {week.map((d) => (
            <section key={d.date}>
              <div className="row">
                <h3>{dateLabel(d.date, 'long')}</h3>
                {d.games && <Source listing={d} />}
              </div>
              {d.games && d.games.length ? (
                <Games slate={slate} listing={d} />
              ) : (
                <p className="note">
                  {d.games ? 'No NBA games scheduled.' : 'Schedule unavailable for this date.'}
                </p>
              )}
            </section>
          ))}
        </div>
      ) : games?.length && slate ? (
        <Games listing={slate} slate={slate} />
      ) : (
        <div className="idle">
          <h3>{slate ? 'No NBA games scheduled.' : 'Schedule unavailable for this date.'}</h3>
          {!slate && (
            <p className="note">Choose another date or explore the saved December 23 schedule.</p>
          )}
          <div className="actions">
            {day !== '2026-12-24' && (
              <a className="text-link" href="?day=2026-12-23&game=LAL-DEN#results/recap">
                Dec 23 simulations vs finals <Icon name="arrow" />
              </a>
            )}
            {next ? (
              <a className="text-link" href={link(next.date)}>
                View games for {dateLabel(next.date, 'long')} <Icon name="arrow" />
              </a>
            ) : slate ? (
              <button className="text-link" onClick={toggleWeek}>
                Browse the full week <Icon name="arrow" />
              </button>
            ) : (
              <a className="text-link" href="?day=2026-12-23">
                Dec 23 schedule <Icon name="arrow" />
              </a>
            )}
          </div>
        </div>
      )}
      <div className="schedule-source">
        <span>
          {slate && !fullWeek && (
            <>
              <Source listing={slate} /> ·{' '}
            </>
          )}
          All times Eastern
        </span>
        <span>
          {slate?.statsPending ? 'Box scores pending · ' : ''}Dec 23 rosters · Game-specific injury
          reports where available
        </span>
      </div>
    </section>
  );
}
