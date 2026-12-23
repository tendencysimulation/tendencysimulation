import { useState } from 'react';
import { comma, fixed, pct, sum, matchupSummary, winPercentages, type Run, type Line } from './stats';
import { type Analytics, type Controls, randomSeed, RunButton, ScorePanel } from './matchup';
import { CountSelect, Icon } from './ui';

export function Simulations({
  batch,
  match,
  controls,
  recent,
  replay,
}: Analytics & {
  controls: Controls;
  recent: Run[];
  replay: (r: Run) => void;
}) {
  const [seed, set] = useState(String(randomSeed()));
  const { count, setCount, pending, run } = controls;
  const { wins, rate, scores } = matchupSummary(batch);
  return (
    <div className="wrap subpage">
      <div className="mono muted">{match.teams.map((t) => t.code).join(' vs ')} / Synthetic data</div>
      <h1>Simulations</h1>
      <form
        className="settings"
        onSubmit={(e) => {
          e.preventDefault();
          run(+seed);
        }}
      >
        <div>
          <span className="mono">Sample size</span>
          <CountSelect value={count} set={setCount} disabled={pending} />
        </div>
        <div>
          <label htmlFor="seed" className="mono">
            Random seed
          </label>
          <div className="seed">
            <input
              id="seed"
              type="number"
              min="0"
              max="4294967295"
              required
              disabled={pending}
              value={seed}
              onChange={(e) => set(e.target.value)}
            />
            <button
              type="button"
              aria-label="Randomize seed"
              title="Randomize seed"
              disabled={pending}
              onClick={() => set(String(randomSeed()))}
            >
              <Icon name="die" size={18} />
            </button>
          </div>
        </div>
        <RunButton pending={pending} />
      </form>
      <p className="muted note">
        The same seed, sample size and engine version reproduce a run. Larger samples reduce random
        noise. Model assumptions stay the same.
      </p>
      <div className="columns second sim">
        <ScorePanel match={match} batch={batch} />
        <section className="fixture">
          <h2>Current batch</h2>
          <div className="mono muted subtitle">
            {comma(batch.count)} games / Seed {batch.seed}
            {batch.version === 'demo-3' && ' / v3 replay'}
          </div>
          <dl>
            {match.teams.map((t, j) => (
              <div key={t.code}>
                <dt>{t.code} wins</dt>
                <dd>
                  {comma(j ? batch.count - wins : wins)} · {winPercentages(rate)[j]}
                </dd>
              </div>
            ))}
            <div>
              <dt>Mean score</dt>
              <dd>
                {fixed(scores[0])} – {fixed(scores[1])}
              </dd>
            </div>
            <div>
              <dt>Overtime</dt>
              <dd>{pct(batch.ot.filter((n) => n > 0).length / batch.count)}</dd>
            </div>
          </dl>
          <a href="#results" className="text-link">
            Inspect games <Icon name="arrow" />
          </a>
        </section>
      </div>
      <h2>Recent batches</h2>
      <p className="muted note">Up to eight seeds saved on this device for replay.</p>
      {recent.map((r) => (
        <div className="recent" key={r.seed + '-' + r.count + '-' + !!r.legacy}>
          <b>{comma(r.count)} games</b>
          <span className="mono">
            Seed {r.seed}
            {r.legacy && ' · v3'}
          </span>
          {r.seed === batch.seed &&
          r.count === batch.count &&
          !!r.legacy === (batch.version === 'demo-3') ? (
            <a href="#results" className="text-link">
              View <Icon name="arrow" />
            </a>
          ) : (
            <button
              className="text-link"
              disabled={pending}
              onClick={() => {
                set(String(r.seed));
                replay(r);
              }}
            >
              Replay <Icon name="arrow" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function Results({ batch, match }: Analytics) {
  const [index, set] = useState(0);
  const [draft, write] = useState('1');
  function jump(value: number) {
    const i = Math.min(Math.max(1, Math.round(value)), batch.count);
    set(i - 1);
    write(String(i));
  }
  const ot = batch.ot[index];
  const nextOT = batch.ot.findIndex((v, i) => v && i > index);
  const firstOT = batch.ot.findIndex((v) => v > 0);
  const fields = [
    'min',
    'pts',
    'reb',
    'ast',
    'stl',
    'blk',
    'tov',
    'oreb',
    'fgm',
    'fga',
    'tpm',
    'tpa',
    'ftm',
    'fta',
  ] as const;
  function cells(row: Line) {
    return (
      <>
        {fields.map((k) => (
          <td key={k}>{row[k]}</td>
        ))}
      </>
    );
  }
  return (
    <div className="wrap subpage results">
      <div className="mono muted">
        Synthetic data / {comma(batch.count)} simulations / Seed {batch.seed}
        {batch.version === 'demo-3' && ' / v3 replay'}
      </div>
      <h1>Game results</h1>
      <div className="row result-bar">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            jump(+draft);
          }}
        >
          <button
            type="button"
            className="icon"
            aria-label="Previous game"
            disabled={!index}
            onClick={() => jump(index)}
          >
            <Icon name="prev" />
          </button>
          <label>
            Game{' '}
            <input
              type="number"
              min="1"
              max={batch.count}
              required
              value={draft}
              aria-label="Game number"
              onChange={(e) => write(e.target.value)}
              onBlur={() => jump(+draft)}
            />{' '}
            of {comma(batch.count)}
          </label>
          <button
            type="button"
            className="icon"
            aria-label="Next game"
            disabled={index === batch.count - 1}
            onClick={() => jump(index + 2)}
          >
            <Icon name="next" />
          </button>
        </form>
        <div className="actions">
          {firstOT >= 0 && (
            <button className="text-link" onClick={() => jump(1 + (nextOT < 0 ? firstOT : nextOT))}>
              Find overtime
            </button>
          )}
          <button
            className="text-link"
            onClick={() =>
              jump(1 + ((index + 1 + Math.floor(Math.random() * (batch.count - 1))) % batch.count))
            }
          >
            <Icon name="die" />
            Random game
          </button>
        </div>
      </div>
      <div className="final" aria-live="polite">
        <div className="mono">
          Simulation {comma(index + 1)} · {ot ? ot + 'OT' : 'Regulation'} · {batch.possessions[index]}{' '}
          possessions per team
        </div>
        <div className="final-score">
          {match.teams.map((t, i) => (
            <span
              key={t.code}
              className={batch.teams[i].scores[index] > batch.teams[1 - i].scores[index] ? 'winner' : ''}
            >
              {t.code} <b>{batch.teams[i].scores[index]}</b>
            </span>
          ))}
        </div>
      </div>
      {match.teams.map((team, t) => {
        const lines = batch.teams[t].players.map(
          (player) => Object.fromEntries(fields.map((k) => [k, player[k][index]])) as Line,
        );
        const totals = Object.fromEntries(fields.map((k) => [k, sum(lines.map((l) => l[k]))])) as Line;
        return (
          <section key={team.code}>
            <h2>{team.name}</h2>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Player</th>
                    {fields.map((k) => (
                      <th key={k}>{k.replace('tp', '3p')}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {team.players.map((p, i) => (
                    <tr key={p.id}>
                      <td>
                        <a className="name" href={'#players/' + p.id + '/projection'}>
                          {p.name}
                        </a>
                      </td>
                      {lines[i].min ? (
                        cells(lines[i])
                      ) : (
                        <td className="mono muted" style={{ textAlign: 'left' }} colSpan={fields.length}>
                          DNP · Simulated rotation
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Totals</td>
                    {cells(totals)}
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        );
      })}
      <p className="note">
        Each row is from the same simulated game. This demo has no verified NBA results or measured
        forecast accuracy.
      </p>
    </div>
  );
}
