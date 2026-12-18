import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import type { EventItem } from '../lib/types';

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return days > 0 ? `${days}d ${pad(hours)}:${pad(mins)}:${pad(secs)}` : `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

export function CountdownBanner({ event }: { event: EventItem }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const startMs = new Date(event.startTime).getTime();
  const endMs = new Date(event.endTime).getTime();

  let statusClass = 'status-pill status-live';
  let statusText = 'Live Mission';
  let timerLabel = 'Time Remaining';
  let timerValue = formatDuration(endMs - now);

  if (now < startMs) {
    statusClass = 'status-pill status-upcoming';
    statusText = 'Pre-Launch';
    timerLabel = 'Unlocks In';
    timerValue = formatDuration(startMs - now);
  } else if (now > endMs) {
    statusClass = 'status-pill status-ended';
    statusText = 'Completed';
    timerLabel = 'Mission Closed';
    timerValue = '00:00:00';
  }

  return (
    <div
      className="console-panel"
      style={{
        padding: '0.95rem 1.2rem',
        borderTop: `4px solid ${event.themeColor}`,
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '0.9rem',
      }}
    >
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <span className={statusClass}>
            <span className="status-dot" aria-hidden="true" />
            {statusText}
          </span>
          <span className="font-mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {event.bannerMotif.toUpperCase()} DECK • {event.scoringMode.toUpperCase()} SCORING
          </span>
        </div>
        <h1 style={{ margin: '0.35rem 0 0', fontSize: '1.35rem' }}>{event.name}</h1>
      </div>

      <div
        className="console-panel-raised"
        style={{
          padding: '0.55rem 0.95rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.65rem',
        }}
      >
        <Clock size={18} color="var(--visor-cyan)" />
        <div>
          <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
            {timerLabel}
          </div>
          <div className="font-mono" style={{ fontSize: '1.08rem', fontWeight: 700, color: 'var(--visor-cyan)' }}>
            {timerValue}
          </div>
        </div>
      </div>
    </div>
  );
}
