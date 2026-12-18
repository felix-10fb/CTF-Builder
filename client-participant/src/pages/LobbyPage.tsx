import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Link } from 'react-router-dom';
import { Flag, Rocket, Trophy, Users } from 'lucide-react';
import type { EventItem } from '../lib/types';
import { CountdownBanner } from '../components/CountdownBanner';

interface Props {
  events: EventItem[];
  selectedEvent: EventItem | null;
  onSelectEvent: (id: string) => void;
}

export function LobbyPage({ events, selectedEvent, onSelectEvent }: Props) {
  return (
    <div style={{ display: 'grid', gap: '1.2rem' }}>
      {selectedEvent ? (
        <>
          <CountdownBanner event={selectedEvent} />

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '1rem' }}>
            <section className="console-panel" style={{ padding: '1.2rem' }}>
              <h2 style={{ margin: '0 0 0.6rem', fontSize: '1.12rem' }}>Mission Briefing</h2>
              <div className="markdown-body">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {selectedEvent.description || selectedEvent.tagline || 'Welcome aboard.'}
                </ReactMarkdown>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', marginTop: '1.1rem' }}>
                <Link to="/challenges" className="btn-console btn-primary">
                  <Flag size={16} />
                  Open Sector Tasks
                </Link>
                <Link to="/team" className="btn-console btn-amber">
                  <Users size={16} />
                  Crew Bay
                </Link>
                <Link to="/scoreboard" className="btn-console">
                  <Trophy size={16} />
                  Live Scoreboard
                </Link>
              </div>
            </section>

            <section className="console-panel" style={{ padding: '1.2rem', display: 'grid', gap: '0.85rem', alignContent: 'start' }}>
              <h2 style={{ margin: 0, fontSize: '1.12rem' }}>Scoring &amp; Crew Rules</h2>
              <div className="console-panel-raised" style={{ padding: '0.85rem 0.95rem', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                <strong style={{ color: 'var(--visor-cyan)', display: 'block', marginBottom: '0.25rem' }}>
                  {selectedEvent.scoringMode === 'dynamic'
                    ? 'Dynamic Parabolic Decay'
                    : 'Fixed Base Points'}
                </strong>
                {selectedEvent.scoringMode === 'dynamic'
                  ? 'First solver captures full base points. As more crews solve a task, its point value smoothly decays toward the minimum floor for all solvers.'
                  : 'Every verified capture awards the exact configured point value regardless of total solve count.'}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem', fontSize: '0.85rem' }}>
                <div style={{ background: 'var(--hull-surface)', padding: '0.7rem 0.85rem', borderRadius: 12 }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>Max Crew Size</div>
                  <div className="font-mono" style={{ fontWeight: 700, fontSize: '1.05rem' }}>
                    {selectedEvent.maxTeamSize} operatives
                  </div>
                </div>
                <div style={{ background: 'var(--hull-surface)', padding: '0.7rem 0.85rem', borderRadius: 12 }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>Shared Team Solves</div>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--reactor-green)' }}>
                    Enabled (1 award/team)
                  </div>
                </div>
              </div>
            </section>
          </div>
        </>
      ) : (
        <div className="console-panel" style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
          No published missions found yet. Ask an organizer to launch an event in the Command Console.
        </div>
      )}

      {/* Published Events Switcher Cards */}
      {events.length > 0 && (
        <section className="console-panel" style={{ padding: '1.15rem 1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.8rem' }}>
            <Rocket size={18} color="var(--visor-cyan)" />
            <h2 style={{ margin: 0, fontSize: '1.08rem' }}>Available Missions ({events.length})</h2>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.8rem' }}>
            {events.map((evt) => {
              const active = evt.id === selectedEvent?.id;
              return (
                <button
                  key={evt.id}
                  type="button"
                  onClick={() => onSelectEvent(evt.id)}
                  className="console-panel-raised console-card-interactive"
                  style={{
                    textAlign: 'left',
                    padding: '0.9rem 1rem',
                    cursor: 'pointer',
                    borderColor: active ? evt.themeColor : 'var(--console-border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                    <span
                      className={`status-pill ${
                        evt.status === 'LIVE'
                          ? 'status-live'
                          : evt.status === 'UPCOMING'
                            ? 'status-upcoming'
                            : 'status-ended'
                      }`}
                    >
                      <span className="status-dot" />
                      {evt.status}
                    </span>
                    <span className="font-mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      {evt.teamCount ?? 0} crews
                    </span>
                  </div>
                  <div className="font-display" style={{ fontWeight: 700, fontSize: '1.04rem' }}>
                    {evt.name}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                    {evt.tagline}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
