import type { Matchup, Availability } from './stats';
import { gameDate, tipTime } from './schedule';

export function ReportLink({ report }: { report: Availability | null }) {
  if (!report) return <span>No report on file</span>;
  return (
    <a href={report.source} target="_blank" rel="noreferrer">
      NBA injury report · {gameDate(report.asOf).split(',')[0]} · {tipTime(report.asOf)} ↗
    </a>
  );
}

export function status(match: Matchup, team: string, id: string) {
  if (match.lineup && match.lineup !== 'report') return match.out.includes(id) ? 'Out' : 'Selected';
  const submitted = match.availability?.teams[team];
  return submitted ? (submitted[id] ?? 'Not listed') : 'No report';
}

export function Rotation({ match }: { match: Matchup }) {
  const { availability: report, teams } = match;
  if (match.lineup && match.lineup !== 'report') return null;
  const listed = teams.map((t) => t.players.filter((p) => report?.teams[t.code]?.[p.id]));
  if (!report)
    return (
      <div className="rotation note">
        No NBA injury report on file for this matchup. All rostered players receive minutes.
      </div>
    );
  return (
    <details className="rotation">
      <summary>
        Availability{' '}
        <span>
          {teams
            .map(
              (t, i) =>
                t.code +
                (report.teams[t.code]
                  ? ' · ' +
                    listed[i].filter((p) => status(match, t.code, p.id) === 'Out').length +
                    ' out'
                  : ' · Pending'),
            )
            .join('  /  ')}
        </span>
      </summary>
      <div className="rotation-grid">
        {teams.map((team, i) => (
          <section key={team.code}>
            <h3>{team.name}</h3>
            {listed[i].length === 0 && (
              <p className="note">
                {report.teams[team.code] ? 'No players listed.' : 'Team report unavailable.'}
              </p>
            )}
            {listed[i].map((p) => (
              <a className="row" key={p.id} href={'#players/' + p.id + '/projection'}>
                {p.name}
                <span className="mono">{status(match, team.code, p.id)}</span>
              </a>
            ))}
          </section>
        ))}
      </div>
      <p className="note">
        Only players listed Out sit. Everyone else gets minutes in every simulation. Unresolved
        designations assume participation. <ReportLink report={report} />
      </p>
    </details>
  );
}
