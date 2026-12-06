import type { Bill } from '@veria/shared';
import { useState } from 'react';
import { formatDay } from '../politicos/model';

const shortDate = new Intl.DateTimeFormat('es-CL', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export function BillTimeline({ events }: { events: Bill['timeline'] }) {
  const byDay = new Map<string, Bill['timeline']>();
  for (const event of events) {
    const day = byDay.get(event.date) ?? [];
    day.push(event);
    byDay.set(event.date, day);
  }
  const dates = [...byDay.keys()].sort((a, b) => b.localeCompare(a));
  const [selected, setSelected] = useState<string>();
  const [preview, setPreview] = useState<string>();
  const active = selected && byDay.has(selected) ? selected : dates[0];
  const visible = preview && byDay.has(preview) ? preview : active;

  if (!visible) return <p>Sin hitos registrados para este proyecto.</p>;

  return (
    <div className="bill-timeline">
      <div id="bill-timeline-details" className="timeline-preview" aria-live="polite">
        <p className="legislative-meta">
          <time dateTime={visible}>{formatDay(visible)}</time>
        </p>
        <ul>
          {byDay.get(visible)?.map(({ label, url }) => (
            <li key={`${url}-${label}`}>
              <span>{label}</span>
              <a href={url} target="_blank" rel="noreferrer">
                Ver fuente <span aria-hidden="true">↗</span>
                <span className="sr-only"> de {label}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
      <ol
        className="timeline-dates"
        aria-label="Fechas de los hitos, de más reciente a más antiguo"
      >
        {dates.map((date) => {
          const count = byDay.get(date)?.length ?? 0;
          return (
            <li key={date}>
              <button
                type="button"
                className="timeline-date"
                aria-pressed={date === active}
                aria-controls="bill-timeline-details"
                onPointerEnter={(event) => {
                  if (event.pointerType === 'mouse') setPreview(date);
                }}
                onPointerLeave={() => setPreview(undefined)}
                onFocus={() => setPreview(date)}
                onBlur={() => setPreview(undefined)}
                onClick={() => {
                  setSelected(date);
                  setPreview(undefined);
                }}
              >
                <time dateTime={date}>{shortDate.format(new Date(date))}</time>
                <small>
                  {count} {count === 1 ? 'hito' : 'hitos'}
                </small>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
