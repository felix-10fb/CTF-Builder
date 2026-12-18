import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { CrewAvatar } from '../components/CrewAvatar';
import type { EventItem, SubmissionLogItem, TeamRosterItem } from '../lib/types';

interface Props {
  events: EventItem[];
  selectedEventId: string;
  onSelectEvent: (id: string) => void;
}

export function SubmissionsPage({ events, selectedEventId, onSelectEvent }: Props) {
  const [submissions, setSubmissions] = useState<SubmissionLogItem[]>([]);
  const [teams, setTeams] = useState<TeamRosterItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'correct' | 'incorrect' | 'already_solved'>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!selectedEventId) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    apiRequest<{ submissions: SubmissionLogItem[]; teams: TeamRosterItem[] }>(
      `/api/admin/events/${selectedEventId}/submissions`,
    )
      .then((res) => {
        if (active) {
          setSubmissions(res.submissions);
          setTeams(res.teams);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedEventId]);

  const filtered =
    filter === 'all' ? submissions : submissions.filter((s) => s.result === filter);

  const badgeStyle = (result: SubmissionLogItem['result']) => {
    if (result === 'correct') {
      return { color: 'var(--reactor-green)', background: 'rgba(42, 211, 122, 0.14)' };
    }
    if (result === 'incorrect') {
      return { color: 'var(--emergency-red)', background: 'rgba(255, 77, 90, 0.14)' };
    }
    return { color: 'var(--caution-amber)', background: 'rgba(255, 176, 32, 0.14)' };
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
          <h1 style={{ margin: 0, fontSize: '1.35rem' }}>Submissions &amp; Crews Audit</h1>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            Inspect flag attempt telemetry (valid flags redacted automatically) and team invite codes.
          </p>
        </div>
        <select
          aria-label="Select event"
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
      </div>

      {/* Crew Roster Panel */}
      <section className="console-panel" style={{ padding: '1.1rem 1.2rem' }}>
        <h2 style={{ margin: '0 0 0.75rem', fontSize: '1.08rem' }}>Registered Crews ({teams.length})</h2>
        {loading ? (
          <div style={{ color: 'var(--text-muted)' }}>Loading crews...</div>
        ) : teams.length === 0 ? (
          <div style={{ color: 'var(--text-muted)' }}>No teams registered yet.</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '0.7rem' }}>
            {teams.map((t) => (
              <div
                key={t.id}
                className="console-panel-raised"
                style={{ padding: '0.75rem 0.9rem', display: 'flex', alignItems: 'center', gap: '0.7rem' }}
              >
                <CrewAvatar color={t.suitColor} size={32} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {t.name}
                  </div>
                  <div className="font-mono" style={{ fontSize: '0.74rem', color: 'var(--visor-cyan)' }}>
                    {t.isSolo ? 'SOLO' : `CODE: ${t.inviteCode}`}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {t.memberCount} operative{t.memberCount === 1 ? '' : 's'} • {t.solveCount} solves
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Submission Audit Log */}
      <section className="console-panel" style={{ padding: '1.1rem 1.2rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '0.8rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.08rem' }}>Submission Stream</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {(['all', 'correct', 'incorrect', 'already_solved'] as const).map((status) => (
              <button
                key={status}
                type="button"
                className={`btn-console ${filter === status ? 'btn-primary' : ''}`}
                style={{ padding: '0.32rem 0.7rem', fontSize: '0.78rem' }}
                onClick={() => setFilter(status)}
              >
                {status.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div style={{ color: 'var(--text-muted)' }}>Loading audit stream...</div>
        ) : filtered.length === 0 ? (
          <div style={{ color: 'var(--text-muted)' }}>No submissions matching filter.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--text-muted)', borderBottom: '1.5px solid var(--console-border)' }}>
                  <th style={{ padding: '0.55rem 0.5rem' }}>Crew / Operative</th>
                  <th style={{ padding: '0.55rem 0.5rem' }}>Task</th>
                  <th style={{ padding: '0.55rem 0.5rem' }}>Result</th>
                  <th style={{ padding: '0.55rem 0.5rem' }}>Payload Preview</th>
                  <th style={{ padding: '0.55rem 0.5rem' }}>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => (
                  <tr key={s.id} style={{ borderBottom: '1px solid rgba(51, 72, 107, 0.45)' }}>
                    <td style={{ padding: '0.6rem 0.5rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <CrewAvatar color={s.suitColor} size={24} />
                        <div>
                          <div style={{ fontWeight: 700 }}>{s.teamName}</div>
                          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{s.username}</div>
                        </div>
                      </div>
                    </td>
                    <td style={{ padding: '0.6rem 0.5rem' }}>
                      <div style={{ fontWeight: 600 }}>{s.challengeTitle}</div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{s.category}</div>
                    </td>
                    <td style={{ padding: '0.6rem 0.5rem' }}>
                      <span
                        className="font-mono"
                        style={{
                          ...badgeStyle(s.result),
                          padding: '0.2rem 0.5rem',
                          borderRadius: 999,
                          fontSize: '0.74rem',
                          fontWeight: 700,
                        }}
                      >
                        {s.result}
                      </span>
                    </td>
                    <td className="font-mono" style={{ padding: '0.6rem 0.5rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {s.submittedPreview}
                    </td>
                    <td className="font-mono" style={{ padding: '0.6rem 0.5rem', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      {new Date(s.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
