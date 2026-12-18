import type { EventStatus } from '../lib/types';

export function StatusBadge({ status }: { status: EventStatus }) {
  const map: Record<EventStatus, { label: string; cls: string }> = {
    LIVE: { label: 'Live Mission', cls: 'status-pill status-live' },
    UPCOMING: { label: 'Pre-Launch', cls: 'status-pill status-upcoming' },
    ENDED: { label: 'Completed', cls: 'status-pill status-ended' },
    DRAFT: { label: 'Draft Sealed', cls: 'status-pill status-draft' },
  };
  const info = map[status];
  return (
    <span className={info.cls}>
      <span className="status-dot" aria-hidden="true" />
      {info.label}
    </span>
  );
}
