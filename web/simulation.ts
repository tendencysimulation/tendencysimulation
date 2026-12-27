import {
  labels,
  lineupKey,
  matchupSummary,
  perAppearance,
  type Batch,
  type Matchup,
  type Run,
  type Line,
} from './stats.ts';

const boxKeys = Object.keys(labels).filter((key) => key !== 'pra') as (keyof Line)[];
export const liveKeys = ['pts', 'reb', 'ast'] as const;

type Checkpoint = { completed: number; rate: number };

export function snapshot(batch: Batch, history: readonly Checkpoint[] = []) {
  const { rate, scores } = matchupSummary(batch);
  return {
    completed: batch.count,
    scores,
    rate,
    trace: [...history, { completed: batch.count, rate }],
    players: batch.teams.map((team) =>
      team.players.slice(0, 5).map((player) => liveKeys.map((stat) => perAppearance(player, stat))),
    ),
  };
}

export type Snapshot = ReturnType<typeof snapshot>;

export function checkBatch(b: Batch, run: Run, match: Matchup) {
  if (
    b.version !== match.version ||
    lineupKey(b) !== lineupKey(run) ||
    lineupKey(b) !== lineupKey(match) ||
    (b.out ?? []).join(',') !== (match.out ?? []).join(',') ||
    b.day !== match.day ||
    b.dataRevision !== match.dataRevision ||
    (b.reportTime ?? null) !== (match.availability?.asOf ?? null) ||
    b.seed !== run.seed ||
    b.home !== match.teams[0].code ||
    b.away !== match.teams[1].code ||
    !Number.isInteger(b.count) ||
    b.count < 1 ||
    b.count > run.count ||
    b.ot.length !== b.count ||
    b.possessions.length !== b.count ||
    b.teams.length !== 2 ||
    b.teams.some(
      (team, t) =>
        team.scores.length !== b.count ||
        team.teamRebounds.length !== b.count ||
        team.players.length !== match.teams[t].players.length ||
        team.players.some((p) => boxKeys.some((key) => p[key].length !== b.count)),
    )
  ) {
    throw new Error('Mismatched or incomplete game data');
  }
}

// Only mutate the private working copy. The UI receives small, immutable snapshots
// until the entire response has passed validation.
function append(result: Batch, part: Batch) {
  result.count += part.count;
  result.ot.push(...part.ot);
  result.possessions.push(...part.possessions);
  part.teams.forEach((team, t) => {
    const target = result.teams[t];
    target.scores.push(...team.scores);
    target.teamRebounds.push(...team.teamRebounds);
    team.players.forEach((player, p) => {
      for (const k of boxKeys) target.players[p][k].push(...player[k]);
    });
  });
}

export async function readGames(
  response: Response,
  run: Run,
  match: Matchup,
  update: (value: Snapshot) => Promise<void>,
): Promise<Batch> {
  if (!response.ok || !response.body) throw new Error('Simulation unavailable');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let result: Batch | undefined;
  let trace: Checkpoint[] = [];
  let pending = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (pending + value).split('\n');
      pending = lines.pop()!;
      for (const line of lines) {
        const part: Batch = JSON.parse(line);
        checkBatch(part, run, match);
        if (result) append(result, part);
        else result = part;
        if (result.count > run.count) throw new Error('Extra games in stream');
        const frame = snapshot(result, trace);
        trace = frame.trace;
        await update(frame);
      }
    }
    if (pending || result?.count !== run.count) throw new Error('Incomplete stream');
    return result;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export const animationLimit = 9000;
// Pace the incoming results from the first draw, within a fixed wall-clock
// budget. A slow stream renders on arrival without accumulating extra delays.
export function pacing(start: number, run: Run, skip: AbortSignal, render: (data: Snapshot) => void) {
  const duration = run.count === 10000 ? 3100 : run.count === 1000 ? 1700 : 1000;
  let first: number | undefined;
  return async (data: Snapshot) => {
    const now = performance.now();
    if (skip.aborted || now >= start + animationLimit) return;
    first ??= now;
    const budget = Math.min(duration, start + animationLimit - first);
    const wait = first + (budget * data.completed) / run.count - now;
    render(data);
    if (wait <= 0) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resume, wait);
      function resume() {
        clearTimeout(timer);
        skip.removeEventListener('abort', resume);
        resolve();
      }
      skip.addEventListener('abort', resume, { once: true });
    });
  };
}
