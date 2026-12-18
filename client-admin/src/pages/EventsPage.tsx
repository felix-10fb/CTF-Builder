import { useState } from 'react';
import { Edit3, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { EventItem } from '../lib/types';
import { StatusBadge } from '../components/StatusBadge';
import { EventWizard } from '../components/EventWizard';

interface Props {
  events: EventItem[];
  onRefreshEvents: () => Promise<void>;
  onSelectEvent: (id: string) => void;
}

export function EventsPage({ events, onRefreshEvents, onSelectEvent }: Props) {
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleTogglePublish = async (evt: EventItem) => {
    setError(null);
    try {
      await apiRequest(`/api/admin/events/${evt.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPublished: !evt.isPublished }),
      });
      await onRefreshEvents();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDelete = async (evt: EventItem) => {
    if (!window.confirm(`Delete mission "${evt.name}" and all its challenges, teams, and solves?`)) {
      return;
    }
    setError(null);
    try {
      await apiRequest(`/api/admin/events/${evt.id}`, { method: 'DELETE' });
      await onRefreshEvents();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div style={{ display: 'grid', gap: '1.1rem' }}>
      <div
        className="console-panel"
        style={{
          padding: '1.1rem 1.25rem',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1rem',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem' }}>Mission Control (Events)</h1>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            Configure competition windows, branding motifs, and scoring rules via the Event Wizard.
          </p>
        </div>
        <button
          type="button"
          className="btn-console btn-amber"
          onClick={() => {
            setEditingEvent(null);
            setWizardOpen(true);
          }}
        >
          <Plus size={18} />
          Launch Event Wizard
        </button>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            background: 'rgba(255, 77, 90, 0.14)',
            border: '1.5px solid var(--emergency-red)',
            borderRadius: 12,
            padding: '0.75rem 1rem',
          }}
        >
          {error}
        </div>
      )}

      {events.length === 0 ? (
        <div className="console-panel" style={{ padding: '2.4rem', textAlign: 'center', color: 'var(--text-muted)' }}>
          No missions configured yet. Click <strong>Launch Event Wizard</strong> to spin up your first CTF event.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: '1rem' }}>
          {events.map((evt) => (
            <article
              key={evt.id}
              className="console-panel console-card-interactive"
              style={{
                padding: '1.15rem',
                borderTopWidth: 5,
                borderTopColor: evt.themeColor,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '0.9rem',
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.55rem' }}>
                  <StatusBadge status={evt.status} />
                  <span className="font-mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {evt.bannerMotif.toUpperCase()} • {evt.scoringMode.toUpperCase()}
                  </span>
                </div>
                <h2 style={{ margin: '0 0 0.3rem', fontSize: '1.18rem' }}>{evt.name}</h2>
                <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                  {evt.tagline || 'No tagline provided.'}
                </p>

                <div
                  className="font-mono"
                  style={{
                    marginTop: '0.8rem',
                    padding: '0.55rem 0.7rem',
                    background: 'var(--hull-surface)',
                    borderRadius: 10,
                    fontSize: '0.76rem',
                    color: 'var(--text-secondary)',
                    display: 'grid',
                    gap: '0.2rem',
                  }}
                >
                  <div>START: {new Date(evt.startTime).toLocaleString()}</div>
                  <div>END:&nbsp;&nbsp;&nbsp;{new Date(evt.endTime).toLocaleString()}</div>
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', gap: '0.9rem', fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
                  <span><strong style={{ color: 'var(--text-primary)' }}>{evt.challengeCount ?? 0}</strong> tasks</span>
                  <span><strong style={{ color: 'var(--text-primary)' }}>{evt.teamCount ?? 0}</strong> crews</span>
                  <span><strong style={{ color: 'var(--text-primary)' }}>{evt.solveCount ?? 0}</strong> solves</span>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <button
                    type="button"
                    className="btn-console btn-primary"
                    style={{ fontSize: '0.8rem', padding: '0.45rem 0.75rem' }}
                    onClick={() => {
                      setEditingEvent(evt);
                      setWizardOpen(true);
                    }}
                  >
                    <Edit3 size={14} />
                    Configure
                  </button>
                  <button
                    type="button"
                    className="btn-console"
                    style={{ fontSize: '0.8rem', padding: '0.45rem 0.75rem' }}
                    onClick={() => handleTogglePublish(evt)}
                  >
                    {evt.isPublished ? 'Unpublish' : 'Publish'}
                  </button>
                  <button
                    type="button"
                    className="btn-console btn-danger"
                    style={{ fontSize: '0.8rem', padding: '0.45rem 0.65rem', marginLeft: 'auto' }}
                    onClick={() => handleDelete(evt)}
                    aria-label={`Delete ${evt.name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {wizardOpen && (
        <EventWizard
          initialEvent={editingEvent}
          onClose={() => setWizardOpen(false)}
          onSaved={async (saved) => {
            setWizardOpen(false);
            await onRefreshEvents();
            onSelectEvent(saved.id);
          }}
        />
      )}
    </div>
  );
}
