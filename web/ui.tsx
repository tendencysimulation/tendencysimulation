import { useEffect, useRef, useState, type ReactNode } from 'react';
import { drawGraphic, postText, type GraphicData } from './graphic';
import { comma, counts, type Team } from './stats';

const paths = {
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  next: 'm9 5 7 7-7 7',
  prev: 'm15 5-7 7 7 7',
  down: 'm5 9 7 7 7-7',
  export: 'M12 15V3m-5 5 5-5 5 5M4 14v6h16v-6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  close: 'M5 5l14 14M5 19 19 5',
  copy: 'M8 8h12v13H8zM15 8V3H3v13h5',
  die: 'M3 3h18v18H3zM7 7h.5m9 0h.5M7 17h.5m9 0h.5M12 12h.5',
  plus: 'M12 5v14M5 12h14',
  expand: 'M6 18 18 6M6 6h12v12',
  play: 'M6 3v18l15-9Z',
};
export function Icon({ name, size = 16 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={name === 'play' ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={name === 'play' ? 0 : 1.7}
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Mark() {
  return (
    <a href="./" className="brand" aria-label="Tendency home">
      <svg viewBox="0 0 40 28" fill="currentColor" aria-hidden="true">
        <path d="M0 28 10 0h8L8 28zm11 0L21 0h8L19 28zm11 0L32 0h8L30 28z" />
      </svg>
      TENDENCY
    </a>
  );
}
export function TeamSwitch({
  teams,
  value,
  set,
}: {
  teams: Team[];
  value: number;
  set: (n: number) => void;
}) {
  return (
    <div className="switch" role="group" aria-label="Team">
      {teams.map((t, i) => (
        <button key={t.code} aria-pressed={value === i} onClick={() => set(i)}>
          {t.code}
        </button>
      ))}
    </div>
  );
}
export function CountSelect({
  value,
  set,
  disabled,
}: {
  value: number;
  set: (n: number) => void;
  disabled: boolean;
}) {
  return (
    <label className="select count">
      <select
        aria-label="Simulation count"
        value={value}
        disabled={disabled}
        onChange={(e) => set(+e.target.value)}
      >
        {counts.map((c) => (
          <option value={c} key={c}>
            {comma(c)} games
          </option>
        ))}
      </select>
      <Icon name="down" size={14} />
    </label>
  );
}
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="panel">
        <div className="row">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={21} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
const formats = [
  [1600, 900],
  [1200, 1200],
  [1080, 1350],
];
export function Share({ options, close }: { options: GraphicData[]; close: () => void }) {
  const [index, setIndex] = useState(0);
  const [format, set] = useState(0);
  const [message, status] = useState('');
  const [ready, enable] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const data = options[index];
  const [w, h] = formats[format];
  useEffect(() => {
    let stale = false;
    enable(false);
    status('');
    document.fonts.ready.then(() => {
      if (!stale) {
        drawGraphic(canvas.current!, data);
        enable(true);
      }
    });
    return () => {
      stale = true;
    };
  }, [data, w, h]);
  function download() {
    canvas.current!.toBlob((blob) => {
      if (!blob) return status('Could not render PNG. Please retry.');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'tendency-' + data.type + '-' + w + 'x' + h + '.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    });
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(postText(data));
      status('Post copied');
    } catch {
      status('Select and copy the text below.');
    }
  }
  return (
    <Dialog title="Export graphic" onClose={close}>
      <div className="share-options">
        <label className="select">
          <select aria-label="Graphic" value={index} onChange={(e) => setIndex(+e.target.value)}>
            {options.map((d, j) => (
              <option key={j} value={j}>
                {d.type === 'matchup'
                  ? 'Matchup summary'
                  : d.title +
                    ' · ' +
                    (d.type === 'history' ? 'History' : 'Projection') +
                    ' · ' +
                    d.subtitle}
              </option>
            ))}
          </select>
          <Icon name="down" />
        </label>
        <label className="select">
          <select aria-label="Image size" value={format} onChange={(e) => set(+e.target.value)}>
            {formats.map(([x, y], j) => (
              <option key={j} value={j}>
                {x} × {y}
              </option>
            ))}
          </select>
          <Icon name="down" />
        </label>
      </div>
      <div className="preview">
        <canvas width={w} height={h} ref={canvas} aria-label={postText(data)} />
      </div>
      <div className="actions">
        <button className="primary" disabled={!ready} onClick={download}>
          <Icon name="download" />
          Download PNG
        </button>
        <button className="secondary" onClick={copy}>
          <Icon name="copy" />
          Copy X post
        </button>
      </div>
      <div role="status">{message}</div>
      <details open={message.startsWith('Select') || undefined}>
        <summary>Suggested post</summary>
        <p className="post">{postText(data)}</p>
      </details>
    </Dialog>
  );
}
export function Method({ close }: { close: () => void }) {
  return (
    <Dialog title="Methodology" onClose={close}>
      <article className="prose">
        <p className="tag">
          <i /> Synthetic demo · Model 01
        </p>
        <h3>What’s real here?</h3>
        <p>
          All games use the December 23, 2026 NBA rosters, including two-way players. The schedule comes
          from the listed source. Team records, rotations and 40 game logs per team are synthetic. The
          engine selects ten players per side in each draw. A DNP describes that simulation only. No
          injury report or live score is connected. The separate Lakers–Warriors date is fictional.
        </p>
        <h3>One draw, one game</h3>
        <p>
          Each team samples a full rotation from its history, preserving 240 regulation minutes. Both
          teams share a pace drawn from the two sets of logs. Minutes and each player’s observed
          per-minute rates determine who takes a two, a three, a two-shot free throw trip or a turnover.
        </p>
        <p>
          Players convert shots at their sample rates. Each missed field goal or missed final free throw
          produces a rebound. An offensive rebound extends play. Only a teammate can assist a made field
          goal. A tie adds five minutes for each of the five most-used players per team until there’s a
          winner.
        </p>
        <h3>During a run</h3>
        <p>
          The tally updates after each group of games finishes. Win rates, mean scores and player
          averages include every game counted so far. Skipping the animation keeps the same draws.
        </p>
        <h3>Reading the charts</h3>
        <p>
          Win frequency counts simulated wins including overtime. Score curves show Gaussian-smoothed
          frequency per point using Scott’s bandwidth. Hover, touch or use arrow keys to inspect the
          charts. Player bars use observed counts. The 10th and 90th percentiles delimit the central 80%
          of simulated outcomes.
        </p>
        <p>
          Usage estimates the share of plays a player finishes while on court using shot attempts, free
          throw trips and turnovers, assuming steady team pace. Shooting percentages pool attempts.
        </p>
        <h3>Limits of this baseline</h3>
        <p>
          There is no fitted home advantage, injury effect, opponent-specific shooting adjustment or
          play-by-play lineup tracking. Rates stay fixed across draws. Small splits are noisy.
          Frequencies have no real-world calibration. More games reduce sampling noise, without
          correcting model error.
        </p>
        <p>
          Reproduce a batch using its seed and size under Simulations. Older runs marked v3 use their
          original draw order through Replay. Results lists simulated games only. Accuracy against actual
          NBA outcomes has yet to be measured.
        </p>
      </article>
    </Dialog>
  );
}
