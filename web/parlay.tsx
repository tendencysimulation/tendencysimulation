import { useEffect, useState } from 'react';
import { type Analytics } from './matchup';
import { comma, fixed, mean, pct, scenario } from './stats';
import {
  breakdown,
  grade,
  implied,
  marketKey,
  outcomes,
  props,
  title,
  type Leg,
  type Prop,
  type Market,
} from './markets';
import { Icon } from './ui';
import './parlay.css';

const markets = {
  winner: 'Moneyline',
  spread: 'Point spread',
  total: 'Game total',
  team: 'Team total',
  player: 'Player prop',
};
export type Ticket = { legs: Leg[]; odds: string; decimal: boolean };
export const emptyTicket: Ticket = { legs: [], odds: '', decimal: false };
type Props = Analytics & { ticket: Ticket; save: (t: Ticket) => void };

export function Parlay({ match: m, batch: b, ticket, save }: Props) {
  const { legs, odds, decimal } = ticket;
  useEffect(() => {
    document.querySelector('.match-tools')?.scrollIntoView();
  }, []);
  const nextMarket = (items: Leg[]): Market =>
    !items.some((l) => marketKey(l) === 'margin')
      ? 'winner'
      : !items.some((l) => l.market === 'total')
        ? 'total'
        : 'player';
  const [entry, setEntry] = useState<Leg>({
    market: nextMarket(legs),
    side: 0,
    player: '',
    stat: 'pts',
    under: false,
    line: 0,
  });
  const [line, setLine] = useState('');
  const [editing, edit] = useState<number | null>(null);
  const { market, side, stat } = entry;
  const player = market === 'player',
    spread = market === 'spread',
    winner = market === 'winner';
  const roster = m.teams[side].players;
  const id = entry.player || roster.find((p) => !m.out.includes(p.id))?.id || '';
  const draft = { ...entry, player: id, line: winner ? 0 : Number(line) };
  const values = outcomes(m, b, draft);
  const valid =
    winner ||
    (line.trim() !== '' && Number.isSafeInteger(draft.line * 2) && (spread || draft.line >= 0));
  const duplicate = legs.some((leg, i) => editing !== i && marketKey(leg) === marketKey(draft));
  const error = !values
    ? 'Player excluded. Choose an active player.'
    : duplicate
      ? 'Already selected. Edit the existing leg to change its line.'
      : !valid && line
        ? 'Use a whole or half point.'
        : null;
  const preview = values && valid ? breakdown([grade(draft, values)]) : null;
  const rows = legs.map((l) => {
    const xs = outcomes(m, b, l);
    return xs && grade(l, xs);
  });
  const result = legs.length && rows.every(Boolean) ? breakdown(rows as number[][]) : null;
  const rate = implied(odds, decimal);
  function update(p: Partial<Leg>) {
    setEntry({ ...entry, ...p });
    setLine('');
  }
  function reset(items = legs) {
    edit(null);
    setLine('');
    setEntry({ ...entry, market: nextMarket(items), stat: 'pts', player: '', under: false });
  }
  function change(next: Leg[]) {
    save({ ...ticket, legs: next, odds: '' });
    reset(next);
  }
  const amount = editing === null ? legs.length + 1 : editing + 1;
  const blocked = !!error || !preview || (editing === null && legs.length >= 8);
  return (
    <section className="parlay" aria-label="Same-game parlay">
      <div className="row parlay-title">
        <h2>Same-game parlay</h2>
        <span className="mono">
          {b.away} at {b.home} · {m.day}
        </span>
        <span className="mono">{comma(b.count)} simulations · OT included</span>
      </div>
      <div className="parlay-grid">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (blocked) return;
            change(
              editing === null ? [...legs, draft] : legs.map((l, i) => (i === editing ? draft : l)),
            );
            if (matchMedia('(max-width:760px)').matches)
              requestAnimationFrame(() => document.getElementById('selections')?.focus());
          }}
        >
          <div className="row">
            <h3>
              {editing !== null
                ? 'Edit selection'
                : legs.length === 8
                  ? 'Eight selections added'
                  : 'Selection ' + String(amount).padStart(2, '0')}
            </h3>
            {editing !== null && (
              <button type="button" className="text-link" onClick={() => reset()}>
                Cancel edit
              </button>
            )}
          </div>
          <div className="leg-fields">
            <label>
              Market
              <select
                id="market-start"
                value={market}
                onChange={(e) => update({ market: e.target.value as Market, player: '', under: false })}
              >
                {Object.entries(markets).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            {market !== 'total' && (
              <label>
                Team
                <select
                  value={side}
                  onChange={(e) => update({ side: Number(e.target.value), player: '' })}
                >
                  {m.teams.map((t, i) => (
                    <option key={i} value={i}>
                      {t.code}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {player && (
              <>
                <label className="wide">
                  Player
                  <select value={id} onChange={(e) => update({ player: e.target.value })}>
                    {roster.map((p) => (
                      <option key={p.id} value={p.id} disabled={m.out.includes(p.id)}>
                        {p.name}
                        {m.out.includes(p.id) ? ' · Excluded' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="wide">
                  Player stat
                  <select value={stat} onChange={(e) => update({ stat: e.target.value as Prop })}>
                    {Object.entries(props).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {!spread && !winner && (
              <label>
                Direction
                <select
                  value={entry.under ? 'under' : 'over'}
                  onChange={(e) => setEntry({ ...entry, under: e.target.value === 'under' })}
                >
                  <option value="over">Over</option>
                  <option value="under">Under</option>
                </select>
              </label>
            )}
            {!winner && (
              <label className={spread || market === 'total' ? 'wide' : ''}>
                {spread ? 'Spread for ' + m.teams[side].code : 'Line'}
                <input
                  type="number"
                  step="0.5"
                  min={spread ? undefined : 0}
                  placeholder={spread ? 'e.g. -3.5' : 'Enter line'}
                  value={line}
                  onChange={(e) => setLine(e.target.value)}
                />
              </label>
            )}
          </div>
          <div className="draft-result" aria-live="polite">
            {values && !winner && (
              <div className="row">
                <span>Simulated mean {spread ? 'margin' : ''}</span>
                <b>{fixed(mean(values))}</b>
              </div>
            )}
            {preview && (
              <>
                <div className="row">
                  <span>{winner ? title(m, draft) : 'Line hit'}</span>
                  <b>{pct(preview.hits / b.count)}</b>
                </div>
                <div className="market-track">
                  <i style={{ width: pct(preview.hits / b.count) }} />
                </div>
                <span className="mono">
                  {comma(preview.hits)} hit · {comma(preview.pushes)} push · {comma(preview.losses)} miss
                </span>
              </>
            )}
            {preview && values && !winner && !duplicate && (
              <div className="alt-lines" role="group" aria-label="Alternate lines">
                {[-1, 0, 1].map((delta) => {
                  const alt = draft.line + delta;
                  const count = grade({ ...draft, line: alt }, values).filter((x) => x > 0).length;
                  return (
                    <button
                      key={delta}
                      type="button"
                      disabled={!spread && alt < 0}
                      aria-pressed={!delta}
                      onClick={() => setLine(String(alt))}
                    >
                      {spread && alt > 0 ? '+' : ''}
                      {alt}
                      <b>{!spread && alt < 0 ? '—' : pct(count / b.count)}</b>
                    </button>
                  );
                })}
              </div>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
          <button className="primary" disabled={blocked}>
            <Icon name={editing === null ? 'plus' : 'arrow'} />
            {editing === null ? 'Add selection' : 'Save changes'}
          </button>
          <p className="note">
            Enter your own lines. One selection per market, up to eight. Moneyline and spread share the
            same margin.
          </p>
        </form>
        <div className="ticket">
          <div className="row">
            <h3 id="selections" tabIndex={-1}>
              Selections · {legs.length}
            </h3>
            {!!legs.length && (
              <button className="text-link" onClick={() => change([])}>
                Clear all
              </button>
            )}
          </div>
          {!legs.length && (
            <p className="empty-ticket">
              Start with one selection to see its hit rate. Add another to see how often both hit in the
              same game.
            </p>
          )}
          {legs.map((l, i) => (
            <div className="ticket-leg" key={marketKey(l)}>
              <div>
                <b>{title(m, l)}</b>
                <small>
                  {result
                    ? pct(result.wins[i] / b.count) + ' hit · ' + comma(result.tied[i]) + ' pushes'
                    : rows[i]
                      ? ''
                      : 'Excluded from lineup'}
                </small>
              </div>
              <button
                aria-label={'Edit ' + title(m, l)}
                onClick={() => {
                  edit(i);
                  setEntry(l);
                  setLine(String(l.line));
                  document.getElementById('market-start')?.focus();
                }}
              >
                Edit
              </button>
              <button
                aria-label={'Remove ' + title(m, l)}
                onClick={() => change(legs.filter((_, j) => j !== i))}
              >
                <Icon name="close" />
              </button>
            </div>
          ))}
          {!!legs.length && legs.length < 8 && (
            <button
              className="more-leg"
              onClick={() => {
                reset();
                document.getElementById('market-start')?.focus();
              }}
            >
              Add another selection <Icon name="plus" />
            </button>
          )}
          {!!legs.length && !result && (
            <p role="alert">The lineup changed. Remove or replace excluded players to recalculate.</p>
          )}
          {result && (
            <div aria-live="polite" className="ticket-result">
              <span className="mono">
                {legs.length === 1 ? 'Single selection hit' : 'All legs hit'} ·{' '}
                {scenario(m) || 'Report rules'}
              </span>
              <strong>{pct(result.hits / b.count)}</strong>
              <div className="market-track">
                <i style={{ width: pct(result.hits / b.count) }} />
                <i style={{ width: pct(result.pushes / b.count) }} />
              </div>
              <div className="market-counts">
                {['Hit', 'Push only', 'Miss'].map((v, i) => (
                  <div key={v}>
                    <span>{v}</span>
                    <b>{comma([result.hits, result.pushes, result.losses][i])}</b>
                  </div>
                ))}
              </div>
              {legs.length > 1 && (
                <>
                  <p>
                    With independent legs the rate would be <b>{pct(result.independent)}</b>. The figure
                    above counts actual combinations in this batch.
                  </p>
                  <details>
                    <summary>What missed by one leg?</summary>
                    {legs.map((l, i) => (
                      <p key={i}>
                        {title(m, l)} was the only miss in <b>{comma(result.soleMiss[i])}</b> games.
                      </p>
                    ))}
                  </details>
                </>
              )}
              {result.pushes > 0 && (
                <p>
                  Push only means at least one tie and no losses. Settlement and repricing vary by
                  sportsbook.
                </p>
              )}
            </div>
          )}
          {result && (
            <div className="price-check">
              <h3>
                Odds check <small>Optional</small>
              </h3>
              <div className="leg-fields">
                <label>
                  Odds format
                  <select
                    value={decimal ? 'decimal' : 'american'}
                    onChange={(e) =>
                      save({ ...ticket, decimal: e.target.value === 'decimal', odds: '' })
                    }
                  >
                    <option value="american">American</option>
                    <option value="decimal">Decimal</option>
                  </select>
                </label>
                <label>
                  {legs.length > 1 ? 'Parlay odds' : 'Odds'}
                  <input
                    type="text"
                    placeholder={decimal ? 'e.g. 2.50' : 'e.g. +150'}
                    value={odds}
                    onChange={(e) => save({ ...ticket, odds: e.target.value })}
                  />
                </label>
              </div>
              {odds && (
                <p role="status">
                  {rate === null ? (
                    decimal ? (
                      'Enter decimal odds above 1.'
                    ) : (
                      'Enter whole odds of +100 or higher, or −100 or lower.'
                    )
                  ) : (
                    <>
                      Price implies <b>{pct(rate)}</b> before adjusting for the sportsbook margin.{' '}
                      {result.pushes > 0 && 'Pushes prevent a direct comparison.'}
                    </>
                  )}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
      <p className="note">
        Pregame simulation frequencies only. The model has not been validated for betting or parlay
        pricing. No live odds or wagers. <a href="#results/backtest">Review model performance ↗</a>
      </p>
    </section>
  );
}
