import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Analytics } from './matchup';
import { Icon, TeamSwitch } from './ui';
import { status } from './availability';
import { abbr, comma, fixed, labels, sample, type Stat } from './stats';
import { historyValues, projectionValues, type ColumnKey } from './projectionStats';
import { PlayerCompare } from './playerCompare';
import './projections.css';

const stats: ColumnKey[] = [
  'pts',
  'reb',
  'ast',
  'tpm',
  'pra',
  'min',
  'stl',
  'blk',
  'tov',
  'oreb',
  'dreb',
  'fgm',
  'fga',
  'fg%',
  'tpa',
  '3p%',
  'ftm',
  'fta',
  'ft%',
];
const titles: Record<ColumnKey, string> = {
  ...labels,
  ppg: 'Season points per game',
  gp: 'Games played',
  dreb: 'Defensive rebounds',
  'fg%': 'Field goal percentage',
  '3p%': 'Three-point percentage',
  'ft%': 'Free throw percentage',
};
const isStat = (key: string): key is Stat => Object.hasOwn(labels, key);
const short = (key: ColumnKey) => (isStat(key) ? abbr(key) : key.toUpperCase());
type Sort = { key: ColumnKey | 'player'; direction: 'ascending' | 'descending' };

function useColumns(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(0);
  const [offset, set] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => resize(el.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);
  // Fit whole columns. Both native swipes and the slider use the same scroll position.
  const player = Math.round(Math.min(215, width * (width < 350 ? 0.39 : 0.425)));
  const visible = Math.min(count, Math.max(width < 274 ? 3 : 4, Math.floor((width - player) / 56)));
  const cell = (width - player) / visible;
  const max = count - visible;
  const first = Math.min(max, offset);
  const move = (value: number) => {
    const index = Math.min(max, Math.max(0, value));
    ref.current!.scrollLeft = index * cell;
    set(index);
  };
  useLayoutEffect(() => {
    ref.current!.scrollLeft = Math.min(max, offset) * cell;
    // Realign the current stat when the viewport changes, never during a swipe.
  }, [width]);
  function onScroll() {
    if (cell) set(Math.max(0, Math.min(max, Math.round(ref.current!.scrollLeft / cell))));
  }
  return { ref, player, cell, first, visible, max, move, onScroll };
}

export function Projections({ match, batch }: Analytics) {
  const [team, setTeam] = useState(0);
  const [sampleWindow, choose] = useState('simulation');
  const [sort, order] = useState<Sort>({ key: 'pts', direction: 'descending' });
  const [bottom, atBottom] = useState(false);
  const [compare, open] = useState(false);
  const current = match.teams[team];
  const opponent = match.teams[1 - team].code;
  const projected = sampleWindow === 'simulation';
  const columns: ColumnKey[] = [projected ? 'ppg' : 'gp', ...stats];
  const { ref, player, cell, first, visible, max, move, onScroll } = useColumns(columns.length);
  const sims = batch.teams[team].players;
  const rows = useMemo(
    () =>
      current.players.map((p, i) => ({
        p,
        out: match.out.includes(p.id),
        values: projected
          ? projectionValues(p, sims[i])
          : historyValues(sample(p, opponent, sampleWindow)),
      })),
    [current, match, sims, opponent, sampleWindow, projected],
  );
  const sorted = useMemo(
    () =>
      [...rows].sort((a, b) => {
        const sign = sort.direction === 'descending' ? -1 : 1;
        if (projected && a.out !== b.out) return a.out ? 1 : -1;
        if (sort.key === 'player') return sign * a.p.name.localeCompare(b.p.name);
        const left = a.values[sort.key],
          right = b.values[sort.key];
        if (left === null || right === null) return Number(left === null) - Number(right === null);
        return sign * (left - right);
      }),
    [rows, sort, projected],
  );
  useLayoutEffect(() => {
    ref.current!.scrollTop = 0;
  }, [team, sampleWindow, sort]);
  function header(key: Sort['key']) {
    const name = key === 'player' ? 'Player' : titles[key];
    const label = key === 'player' ? 'Player' : short(key);
    const active = sort.key === key;
    const direction = active ? sort.direction : undefined;
    function toggle() {
      const desc = active ? direction === 'ascending' : key !== 'player';
      order({ key, direction: desc ? 'descending' : 'ascending' });
    }
    return (
      <th key={key} scope="col" aria-sort={direction} data-stat={key}>
        <button type="button" onClick={toggle} title={name + ' · Sort'} aria-label={'Sort by ' + name}>
          {label}
          {key === 'player' && <span className="roster-count">({rows.length})</span>}
          {active && <Icon name="down" size={11} />}
        </button>
      </th>
    );
  }
  const range = columns.slice(first, first + visible);
  function scrollRoster() {
    const el = ref.current!;
    const page = el.clientHeight - el.querySelector('thead')!.clientHeight;
    el.scrollTop = bottom ? 0 : el.scrollTop + page;
  }
  const historyEmpty = !projected && !rows.some((row) => row.values.gp);
  return (
    <section className="projection-panel" aria-label="Player projections">
      <div className="row">
        <h2>Player projections</h2>
        <TeamSwitch teams={match.teams} value={team} set={setTeam} />
      </div>
      <div className="row projection-tools">
        <label className="select">
          <select
            aria-label="Projection sample"
            value={sampleWindow}
            onChange={(e) => {
              choose(e.target.value);
              if (sort.key === 'gp' || sort.key === 'ppg')
                order({ key: 'pts', direction: 'descending' });
            }}
          >
            <option value="simulation">Simulated averages</option>
            <option value="season">Season averages</option>
            {[5, 10, 20].map((n) => (
              <option key={n} value={n}>
                Last {n} games
              </option>
            ))}
            <option value="vs">vs {opponent} this season</option>
          </select>
          <Icon name="down" size={14} />
        </label>
        <button className="text-link" onClick={() => open(true)}>
          Compare players <Icon name="expand" size={14} />
        </button>
      </div>
      <div
        className="projection-scroll"
        ref={ref}
        tabIndex={0}
        role="region"
        aria-label={
          current.name + ' player statistics. Scroll down for more players or across for more stats.'
        }
        onScroll={(e) => {
          onScroll();
          const el = e.currentTarget;
          atBottom(el.scrollTop + el.clientHeight >= el.scrollHeight - 2);
        }}
        style={{ scrollPaddingLeft: player }}
      >
        <table
          className="projections"
          aria-label={current.code + ' ' + (projected ? 'projections' : 'game history')}
          style={{ width: player + cell * columns.length }}
        >
          <colgroup>
            <col style={{ width: player }} />
            {columns.map((k) => (
              <col key={k} style={{ width: cell }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {header('player')}
              {columns.map(header)}
            </tr>
          </thead>
          <tbody>
            {sorted.map(({ p, values, out }) => (
              <tr key={p.id} data-out={projected && out}>
                <td>
                  <a
                    href={'#players/' + p.id + (projected ? '/projection' : '/history/' + sampleWindow)}
                  >
                    <span className="jersey">{p.number}</span>
                    <span>
                      {p.name}
                      {projected && (out || !p.games.length) && (
                        <small>
                          {out
                            ? match.availability?.teams[current.code]?.[p.id]
                              ? 'DNP · ' + status(match, current.code, p.id)
                              : 'Excluded'
                            : 'Reserve estimate'}
                        </small>
                      )}
                    </span>
                  </a>
                </td>
                {columns.map((k) => {
                  const value = values[k];
                  return (
                    <td
                      key={k}
                      data-stat={k}
                      data-sorted={sort.key === k}
                      title={k === 'ppg' ? titles[k] + ' · ' + p.games.length + ' games' : titles[k]}
                    >
                      {value === null ? '—' : k === 'gp' ? value : fixed(value)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="stat-slider">
        <span className="mono">
          Stats {first + 1}–{first + visible} / {columns.length}
        </span>
        <button
          aria-label="Previous statistics"
          disabled={first === 0}
          onClick={() => move(first - visible)}
        >
          <Icon name="prev" size={17} />
        </button>
        <input
          type="range"
          min="0"
          max={max}
          step="1"
          value={first}
          aria-label="Visible statistics"
          aria-valuetext={range.map((k) => titles[k]).join(', ')}
          onChange={(e) => move(e.target.valueAsNumber)}
        />
        <button
          aria-label="Next statistics"
          disabled={first === max}
          onClick={() => move(first + visible)}
        >
          <Icon name="next" size={17} />
        </button>
      </div>
      <div className="row projection-footer">
        <p className="projection-note" role="status">
          {projected
            ? 'Season PPG · ' + comma(batch.count) + ' simulations'
            : historyEmpty
              ? 'No appearances against ' + opponent + ' this season.'
              : 'GP counts appearances. Small samples can vary.'}
        </p>
        <button onClick={scrollRoster} className="text-link" data-up={bottom}>
          {bottom ? 'Back to top' : 'More players'}
          <Icon name="down" size={15} />
        </button>
      </div>
      {compare && (
        <PlayerCompare
          match={match}
          batch={batch}
          initialTeam={team}
          initialId={sorted.find((r) => !r.out)?.p.id}
          initialStat={isStat(sort.key) ? sort.key : 'pts'}
          close={() => open(false)}
        />
      )}
    </section>
  );
}
