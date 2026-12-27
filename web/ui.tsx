import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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
  useLayoutEffect(() => {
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
                  : d.type === 'backtest'
                    ? 'Backtest · Team score error'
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
          <i /> 2026–27 regular season · Model 2026-12-23.2
        </p>
        <h3>What’s in this snapshot?</h3>
        <p>
          The December 23 pregame snapshot includes 437 completed regular-season games through December
          22. ESPN box scores cover 9,613 appearances across all 30 teams. Stats follow players across
          trades. Team results stay with the team that played. The Cup final is excluded.
        </p>
        <p>
          Data from{' '}
          <a
            href="https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_nba_player_boxscores"
            target="_blank"
            rel="noreferrer"
          >
            SportsDataverse
          </a>{' '}
          under{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
            CC BY 4.0
          </a>
          . Later dates also use all 15{' '}
          <a href="https://www.espn.com/nba/scoreboard/_/date/20261223" target="_blank" rel="noreferrer">
            December 23 ESPN finals
          </a>{' '}
          and verified finals from subsequent complete game days. Only earlier dates enter the model.
          Live scores are shown separately. If the scoreboard cannot refresh, we label the last saved
          data. Team rosters are still from December 23.
        </p>
        <h3>How does a rematch change the forecast?</h3>
        <p>
          We estimate offense, opponent defense, pace and home advantage from earlier games. On
          rematches, we compare scoring in previous meetings with what the team ratings would suggest for
          those venues. A coefficient fitted across the league determines the adjustment. The first
          meeting gets no extra adjustment. Team scoring targets shift two- and three-point shooting
          rates.
        </p>
        <h3>Who plays?</h3>
        <p>
          By default, only players explicitly listed Out in the pregame NBA report sit. Every other
          roster member receives at least one minute in every draw. Questionable and doubtful players are
          included. Without a report we include everyone. This assumption can give reserves more playing
          time than they get in real games. Edit lineups to model a hypothetical full roster or your own
          exclusions. This changes minutes and shot allocation without changing the official report.
        </p>
        <p>
          Missed games do not reduce future minutes to zero. We estimate roles from appearances,
          constrain each rotation to 240 minutes and redistribute shots. Players without appearances use
          pooled rates and a reserve role based on first appearances after opening night.
        </p>
        <h3>How does a game unfold?</h3>
        <p>
          Both teams share a pace draw. We sample rotations with more weight on recent games, using a
          decay rate chosen for next-game minutes. Each team plays 240 regulation minutes. Individual
          rates use season totals with more pooling toward league rates for small samples.
        </p>
        <p>
          Possessions produce shot attempts, two-shot free throw trips or turnovers. A teammate can
          assist a made field goal. An offensive rebound extends the possession. Some misses result in
          team rebounds. Ties add five-minute overtimes until there’s a winner.
        </p>
        <h3>What do the numbers mean?</h3>
        <p>
          Win rates count simulated outcomes. The animation tallies completed games. Player averages
          cover all simulations. We show season points per appearance separately from simulated points.
          P10 to P90 spans the middle 80% of model outcomes. Score curves are smoothed. Historical
          minutes are rounded, and pace and usage are estimates from box scores.
        </p>
        <h3>Limits and calibration</h3>
        <p>
          Pregame reports are dated snapshots. In-game injuries, late scratches, rest, precise
          substitutions, fouls and individual defenders are not modeled. Roster membership is fixed at
          December 23. More draws reduce sampling noise without correcting model error.
        </p>
        <p>
          The retrospective test uses earlier dates only and the available corrected box scores. It
          measures forecast error and calibration. It does not establish betting profitability.
        </p>
        <a className="text-link" href="#results/backtest" onClick={close}>
          Review the backtest <Icon name="arrow" />
        </a>
      </article>
    </Dialog>
  );
}
