import { billProgress } from '../bill-progress';
import { formatDay } from '../politicos/model';

function activityDay(iso: string) {
  const full = formatDay(iso);
  const year = iso.slice(0, 4);
  if (year !== String(new Date().getFullYear())) return full;
  return full.endsWith(` de ${year}`) ? full.slice(0, -` de ${year}`.length) : full;
}

export function BillProgress({
  status,
  activityAt,
  bulletin,
}: {
  status: string;
  activityAt: string;
  bulletin: string;
}) {
  const progress = billProgress(status);
  const tone =
    progress.outcome === 'law' || progress.outcome === 'active' ? progress.outcome : 'stopped';
  const steps = progress.milestones.length - 1;
  const fill = progress.outcome === 'law' ? 1 : progress.index / steps;

  return (
    <div className="bill-progress-row">
      <div className={`bill-progress is-${tone}`}>
        {(progress.outcome === 'active' || progress.outcome === 'law') && (
          <p className="sr-only">{progress.label}</p>
        )}
        <div className="bill-progress-track" aria-hidden="true">
          <span className="bill-progress-fill" style={{ width: `${fill * 100}%` }} />
        </div>
        <ol className="bill-milestones" aria-hidden="true">
          {progress.milestones.map((name, index) => {
            const state =
              progress.outcome === 'law' || index < progress.index
                ? 'done'
                : index === progress.index
                  ? 'current'
                  : 'pending';
            return (
              <li key={name} className={`is-${state}`} title={name}>
                <span className="bill-dot" />
              </li>
            );
          })}
        </ol>
      </div>
      <p className="bill-activity">
        {tone === 'stopped' && <span className="bill-outcome">{progress.label}</span>}
        <time dateTime={activityAt}>{activityDay(activityAt)}</time>
      </p>
      <p className="bill-bulletin">Boletín {bulletin}</p>
    </div>
  );
}
