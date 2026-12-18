import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, LogOut, Rocket, UserPlus, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { EventItem, TeamDetails } from '../lib/types';
import { CrewAvatar, getSuitHex, SUIT_OPTIONS } from '../components/CrewAvatar';
import { CountdownBanner } from '../components/CountdownBanner';

interface Props {
  event: EventItem | null;
}

export function TeamPage({ event }: Props) {
  const [team, setTeam] = useState<TeamDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<string>('red');
  const [inviteInput, setInviteInput] = useState('');
  const [busy, setBusy] = useState(false);

  const loadTeam = useCallback(async () => {
    if (!event) {
      setTeam(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ team: TeamDetails | null }>(`/api/events/${event.id}/teams/me`);
      setTeam(res.team);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [event]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  if (!event) {
    return (
      <div className="console-panel" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
        Select a mission in the Lobby to form a crew.
      </div>
    );
  }

  const handleCreateCrew = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ team: TeamDetails }>(`/api/events/${event.id}/teams`, {
        method: 'POST',
        body: JSON.stringify({ name: newName.trim(), suitColor: newColor }),
      });
      setTeam(res.team);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleJoinCrew = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ team: TeamDetails }>(`/api/events/${event.id}/teams/join`, {
        method: 'POST',
        body: JSON.stringify({ inviteCode: inviteInput.trim() }),
      });
      setTeam(res.team);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleLaunchSolo = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ team: TeamDetails }>(`/api/events/${event.id}/teams/solo`, {
        method: 'POST',
      });
      setTeam(res.team);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/events/${event.id}/teams/leave`, { method: 'POST' });
      setTeam(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const copyCode = async () => {
    if (!team) return;
    await navigator.clipboard.writeText(team.inviteCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div style={{ display: 'grid', gap: '1.15rem' }}>
      <CountdownBanner event={event} />

      {error && (
        <div
          role="alert"
          className="feedback-shake"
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
          Loading Crew Bay...
        </div>
      ) : !team ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
          {/* Create Crew */}
          <form onSubmit={handleCreateCrew} className="console-panel" style={{ padding: '1.2rem', display: 'grid', gap: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Users size={18} color="var(--visor-cyan)" />
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Create a Crew</h2>
            </div>
            <div>
              <label className="console-label" htmlFor="crew-name">
                Crew Name
              </label>
              <input
                id="crew-name"
                className="console-input"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Airlock Raiders"
                required
              />
            </div>
            <div>
              <span className="console-label">Crew Suit Color</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                {SUIT_OPTIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Crew suit ${c}`}
                    onClick={() => setNewColor(c)}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      background: getSuitHex(c),
                      border: newColor === c ? '3px solid #fff' : '2px solid #060a12',
                      cursor: 'pointer',
                    }}
                  />
                ))}
              </div>
            </div>
            <button type="submit" className="btn-console btn-primary" disabled={busy}>
              Form Crew &amp; Generate Invite
            </button>
          </form>

          {/* Join Crew */}
          <form onSubmit={handleJoinCrew} className="console-panel" style={{ padding: '1.2rem', display: 'grid', gap: '0.85rem', alignContent: 'start' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <UserPlus size={18} color="var(--reactor-green)" />
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Join via Invite Code</h2>
            </div>
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              Enter a teammate&apos;s invite code (e.g. <span className="font-mono">RED-CREW</span>) to share flags and points automatically.
            </p>
            <div>
              <label className="console-label" htmlFor="invite-code">
                Invite Code
              </label>
              <input
                id="invite-code"
                className="console-input font-mono"
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
                placeholder="CREW-A1B2C3"
                required
              />
            </div>
            <button type="submit" className="btn-console btn-success" disabled={busy}>
              Join Crew
            </button>
          </form>

          {/* Solo Mode */}
          <div className="console-panel" style={{ padding: '1.2rem', display: 'grid', gap: '0.85rem', alignContent: 'start' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Rocket size={18} color="var(--caution-amber)" />
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Individual / Solo Flight</h2>
            </div>
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              Prefer flying solo? Spin up an individual 1-operative crew instantly and jump straight into the challenge sectors.
            </p>
            <button type="button" className="btn-console btn-amber" disabled={busy} onClick={handleLaunchSolo}>
              Launch Solo Crew
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: '1rem' }}>
          {/* Active Crew Header Card */}
          <section
            className="console-panel"
            style={{
              padding: '1.2rem',
              borderLeft: `6px solid ${getSuitHex(team.suitColor)}`,
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '1rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
              <CrewAvatar color={team.suitColor} size={52} />
              <div>
                <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                  {team.isSolo ? 'Solo Operative' : `Crew Roster (${team.members.length}/${event.maxTeamSize})`}
                </div>
                <h2 style={{ margin: 0, fontSize: '1.35rem' }}>{team.name}</h2>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', alignItems: 'center' }}>
              {!team.isSolo && (
                <button type="button" className="btn-console" onClick={copyCode}>
                  {copied ? <Check size={15} color="var(--reactor-green)" /> : <Copy size={15} />}
                  <span className="font-mono">{team.inviteCode}</span>
                </button>
              )}
              <button type="button" className="btn-console btn-danger" disabled={busy} onClick={handleLeave}>
                <LogOut size={15} />
                Leave Crew
              </button>
            </div>
          </section>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
            {/* Members */}
            <section className="console-panel" style={{ padding: '1.15rem' }}>
              <h3 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem' }}>Assigned Operatives</h3>
              <div style={{ display: 'grid', gap: '0.55rem' }}>
                {team.members.map((m) => (
                  <div
                    key={m.userId}
                    className="console-panel-raised"
                    style={{
                      padding: '0.6rem 0.85rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <CrewAvatar color={m.suitColor} size={30} />
                      <span style={{ fontWeight: 700 }}>{m.username}</span>
                    </div>
                    {team.captainUserId === m.userId && (
                      <span
                        className="font-mono"
                        style={{
                          fontSize: '0.72rem',
                          color: 'var(--caution-amber)',
                          fontWeight: 700,
                        }}
                      >
                        CAPTAIN
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* Shared Team Solves */}
            <section className="console-panel" style={{ padding: '1.15rem' }}>
              <h3 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem' }}>
                Shared Crew Solves ({team.solves.length})
              </h3>
              {team.solves.length === 0 ? (
                <div style={{ color: 'var(--text-muted)', padding: '1rem 0' }}>
                  No flags captured yet. Any teammate&apos;s solve appears here automatically.
                </div>
              ) : (
                <div style={{ display: 'grid', gap: '0.55rem' }}>
                  {team.solves.map((s) => (
                    <div
                      key={s.challengeId}
                      style={{
                        background: 'var(--hull-surface)',
                        border: '1.5px solid var(--console-border)',
                        borderRadius: 12,
                        padding: '0.6rem 0.85rem',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.6rem',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{s.challengeTitle}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          Captured by <strong style={{ color: 'var(--visor-cyan)' }}>{s.solvedByUsername}</strong> • {s.category}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        {s.isFirstBlood && (
                          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--emergency-red)' }}>
                            FIRST BLOOD
                          </div>
                        )}
                        <div className="font-mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {new Date(s.solvedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
