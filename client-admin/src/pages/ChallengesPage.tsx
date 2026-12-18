import { useCallback, useEffect, useState } from 'react';
import { Edit3, EyeOff, FileText, KeyRound, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AdminChallengeItem, EventItem } from '../lib/types';
import { ChallengeEditor } from '../components/ChallengeEditor';

interface Props {
  events: EventItem[];
  selectedEventId: string;
  onSelectEvent: (id: string) => void;
}

const CAT_COLORS: Record<string, string> = {
  Web: '#5CE1E6',
  Crypto: '#A78BFA',
  Pwn: '#FF4D5A',
  Forensics: '#2AD37A',
  Misc: '#FFB020',
};

export function ChallengesPage({ events, selectedEventId, onSelectEvent }: Props) {
  const [challenges, setChallenges] = useState<AdminChallengeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterCat, setFilterCat] = useState<string>('ALL');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingChallenge, setEditingChallenge] = useState<AdminChallengeItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadChallenges = useCallback(async () => {
    if (!selectedEventId) {
      setChallenges([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ challenges: AdminChallengeItem[] }>(
        `/api/admin/events/${selectedEventId}/challenges`,
      );
      setChallenges(res.challenges);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [selectedEventId]);

  useEffect(() => {
    void loadChallenges();
  }, [loadChallenges]);

  const handleDelete = async (ch: AdminChallengeItem) => {
    if (!window.confirm(`Delete challenge "${ch.title}" and remove all attachments?`)) return;
    try {
      await apiRequest(`/api/admin/challenges/${ch.id}`, { method: 'DELETE' });
      await loadChallenges();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const visible =
    filterCat === 'ALL' ? challenges : challenges.filter((c) => c.category === filterCat);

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
          <h1 style={{ margin: 0, fontSize: '1.35rem' }}>Challenge CMS</h1>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            Author Markdown tasks, upload PCAP/binary files, and configure static or dynamic flags.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.7rem', alignItems: 'center' }}>
          <select
            aria-label="Select mission"
            className="console-select"
            style={{ width: 'auto', minWidth: 220 }}
            value={selectedEventId}
            onChange={(e) => onSelectEvent(e.target.value)}
          >
            {events.map((evt) => (
              <option key={evt.id} value={evt.id}>
                {evt.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn-console btn-amber"
            disabled={!selectedEventId}
            onClick={() => {
              setEditingChallenge(null);
              setEditorOpen(true);
            }}
          >
            <Plus size={18} />
            New Challenge
          </button>
        </div>
      </div>

      {/* Category Filter Strip */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
        {['ALL', 'Web', 'Crypto', 'Pwn', 'Forensics', 'Misc'].map((cat) => (
          <button
            key={cat}
            type="button"
            className={`btn-console ${filterCat === cat ? 'btn-primary' : ''}`}
            style={{ padding: '0.4rem 0.85rem', fontSize: '0.82rem' }}
            onClick={() => setFilterCat(cat)}
          >
            {cat}
          </button>
        ))}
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

      {loading ? (
        <div className="console-panel" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
          Loading challenges...
        </div>
      ) : visible.length === 0 ? (
        <div className="console-panel" style={{ padding: '2.2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
          No challenges in this view yet. Create one to populate the sector board.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '1rem' }}>
          {visible.map((ch) => {
            const catHex = CAT_COLORS[ch.category] ?? '#5CE1E6';
            return (
              <article
                key={ch.id}
                className="console-panel console-card-interactive"
                style={{
                  padding: '1.05rem 1.15rem',
                  borderLeft: `5px solid ${catHex}`,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '0.85rem',
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
                    <span
                      style={{
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        color: catHex,
                        letterSpacing: '0.06em',
                      }}
                    >
                      {ch.category} • {ch.difficulty}
                    </span>
                    <span className="font-mono" style={{ fontWeight: 700, color: 'var(--visor-cyan)' }}>
                      {ch.currentPoints} / {ch.basePoints} pts
                    </span>
                  </div>

                  <h2 style={{ margin: '0 0 0.45rem', fontSize: '1.12rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <span>{ch.title}</span>
                    {!ch.isActive && <EyeOff size={15} color="var(--caution-amber)" />}
                  </h2>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'var(--hull-surface)', padding: '0.2rem 0.5rem', borderRadius: 8 }}>
                      <KeyRound size={12} color="var(--reactor-green)" />
                      {ch.flagMode === 'dynamic' ? `Dynamic (${ch.dynamicPrefix}…)` : 'Static Hashed'}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'var(--hull-surface)', padding: '0.2rem 0.5rem', borderRadius: 8 }}>
                      <FileText size={12} />
                      {ch.attachments.length} file{ch.attachments.length === 1 ? '' : 's'}
                    </span>
                    <span style={{ background: 'var(--hull-surface)', padding: '0.2rem 0.5rem', borderRadius: 8 }}>
                      {ch.solveCount} solve{ch.solveCount === 1 ? '' : 's'}
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    className="btn-console btn-primary"
                    style={{ fontSize: '0.8rem', padding: '0.45rem 0.8rem' }}
                    onClick={() => {
                      setEditingChallenge(ch);
                      setEditorOpen(true);
                    }}
                  >
                    <Edit3 size={14} />
                    Edit &amp; Files
                  </button>
                  <button
                    type="button"
                    className="btn-console btn-danger"
                    style={{ fontSize: '0.8rem', padding: '0.45rem 0.65rem', marginLeft: 'auto' }}
                    onClick={() => handleDelete(ch)}
                    aria-label={`Delete ${ch.title}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editorOpen && selectedEventId && (
        <ChallengeEditor
          eventId={selectedEventId}
          initialChallenge={editingChallenge}
          onClose={() => setEditorOpen(false)}
          onSaved={async () => {
            setEditorOpen(false);
            await loadChallenges();
          }}
        />
      )}
    </div>
  );
}
