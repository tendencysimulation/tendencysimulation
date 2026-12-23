import { useEffect, useRef } from 'react';
import { comma, fixed, winPercentages, type Matchup } from './stats';
import { liveKeys, type Snapshot } from './simulation';
import { nickname } from './schedule';
import { Icon } from './ui';
import './live.css';

type Props = {
  match: Matchup;
  count: number;
  progress: Snapshot;
  skip: () => void;
};

export function LiveSimulation({ match, count, progress, skip }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const { completed, rate, scores, players } = progress;
  const rates = winPercentages(rate);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={ref} className="tally" aria-label="Simulation in progress" onCancel={skip}>
      <div className="row">
        <span className="tag">
          <i /> Simulating
        </span>
        <span className="mono tally-count">
          {comma(completed)} / {comma(count)} games
        </span>
      </div>
      <div
        className="tally-track"
        role="progressbar"
        aria-label="Games tallied"
        aria-valuenow={completed}
        aria-valuemin={0}
        aria-valuemax={count}
      >
        <div style={{ transform: 'scaleX(' + completed / count + ')' }} />
      </div>
      <div className="row tally-teams">
        {match.teams.map((team) => (
          <h2 key={team.code}>{nickname(team.name)}</h2>
        ))}
      </div>
      <div className="row win-freq">
        <b>{rates[0]}</b>
        <span className="mono">Win rate</span>
        <b>{rates[1]}</b>
      </div>
      <div className="win-strip">
        <span style={{ width: 100 * rate + '%' }} />
      </div>
      <div className="row score-pair">
        <b>{fixed(scores[0])}</b>
        <span className="mono">Mean score</span>
        <b>{fixed(scores[1])}</b>
      </div>
      <div className="tally-players">
        {match.teams.map((team, t) => (
          <table key={team.code} aria-label={team.name + ' running averages'}>
            <thead>
              <tr>
                <th>{team.code} · Avg</th>
                {liveKeys.map((key) => (
                  <th key={key}>{key}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {players[t].map((values, p) => (
                <tr key={team.players[p].id}>
                  <td>{team.players[p].name}</td>
                  {values.map((v, i) => (
                    <td key={i}>{fixed(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
      <div className="row tally-footer">
        <span className="mono muted">Synthetic stats</span>
        <button className="text-link" onClick={skip}>
          Skip animation <Icon name="arrow" />
        </button>
      </div>
    </dialog>
  );
}
