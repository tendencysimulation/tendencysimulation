import { useState } from 'react';
import { Dialog, Icon } from './ui';
import { comma, type Matchup, type LineupChoice } from './stats';
import { ReportLink } from './availability';
import './lineups.css';

type PickerProps = {
  match: Matchup;
  initial: LineupChoice;
  count: number;
  close: () => void;
  run: (choice: LineupChoice) => void;
};
const modes = { report: 'Injury report', healthy: 'Full health', custom: 'Custom' } as const;

export function LineupPicker({ match, initial, count, close, run }: PickerProps) {
  const { teams, availability: report } = match;
  const listed = teams.flatMap((t) =>
    t.players.filter((p) => report?.teams[t.code]?.[p.id]).map((p) => p.id),
  );
  const [mode, setMode] = useState(initial.lineup);
  const [custom, setCustom] = useState(initial.lineup === 'custom' ? initial.out : listed);
  const [side, setSide] = useState(0);
  const team = teams[side];
  const out = mode === 'report' ? listed : mode === 'healthy' ? [] : custom;
  const active = teams.map((t) => t.players.filter((p) => !out.includes(p.id)).length);
  const atLimit = active[side] <= 5;
  function toggle(id: string) {
    const base = mode === 'healthy' ? listed : out;
    setCustom(base.includes(id) ? base.filter((i) => i !== id) : [...base, id]);
    setMode('custom');
  }
  return (
    <Dialog title="Edit lineups" onClose={close}>
      <div className="lineup-editor">
        <div className="lineup-modes" role="group" aria-label="Lineup mode">
          {(Object.keys(modes) as Array<keyof typeof modes>).map((k) => (
            <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>
              {modes[k]}
            </button>
          ))}
        </div>
        <p className="lineup-help" role="status">
          {mode === 'report'
            ? report
              ? 'Everyone listed sits, even if marked Available. Choose Full health to include them.'
              : 'No report on file. Everyone plays by default.'
            : mode === 'healthy'
              ? 'Everyone plays. Switch to Custom to remove players and apply the report.'
              : 'Uncheck additional players to sit them. Only Full health includes listed players.'}
        </p>
        <div className="lineup-teams" role="group" aria-label="Choose roster">
          {teams.map((t, i) => (
            <button
              key={t.code}
              aria-label={t.code}
              aria-pressed={side === i}
              onClick={() => setSide(i)}
            >
              {t.code}
              <span>{t.players.length - active[i]} sitting</span>
            </button>
          ))}
        </div>
        <div className="lineup-label mono">
          <span aria-live="polite">
            {team.code} · {active[side]} playing
          </span>
          <span>{report?.teams[team.code] ? 'NBA status' : 'Report pending'}</span>
        </div>
        <div className="roster-picker" key={team.code} role="group" aria-label={team.name + ' roster'}>
          {team.players.map((p) => {
            const checked = !out.includes(p.id);
            const note = report?.teams[team.code]?.[p.id];
            return (
              <label key={p.id} data-included={checked}>
                <input
                  type="checkbox"
                  aria-label={'Include ' + p.name}
                  checked={checked}
                  disabled={mode === 'healthy' || !!note || (atLimit && checked)}
                  onChange={() => toggle(p.id)}
                />
                <span>{p.name}</span>
                <span className="mono" data-out={!!note && !checked}>
                  {note ?? '—'}
                </span>
              </label>
            );
          })}
        </div>
        <div className="lineup-source" role="status">
          {atLimit ? (
            'Keep at least five players on each team.'
          ) : report ? (
            <ReportLink report={report} />
          ) : (
            'No official statuses available.'
          )}
        </div>
        <div className="lineup-submit">
          <button
            className="text-link"
            onClick={() => {
              setMode('report');
              setCustom(listed);
            }}
          >
            Reset
          </button>
          <button
            className="primary"
            disabled={active.some((n) => n < 5)}
            onClick={() => run({ lineup: mode, out: mode === 'custom' ? [...custom].sort() : [] })}
          >
            <Icon name="play" size={15} /> Run {comma(count)} simulations
          </button>
        </div>
      </div>
    </Dialog>
  );
}
