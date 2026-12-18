import { useEffect, useRef, useState } from 'react';
import { Activity, Database, Flag, Radio, Trophy, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAudio } from '../lib/audio';
import { connectEventSocket } from '../lib/socket';
import type { EventItem, ScoreboardPayload } from '../lib/types';
import { CrewAvatar } from '../components/CrewAvatar';
import { StatusBadge } from '../components/StatusBadge';
import { ScoreHistoryChart } from '../components/ScoreHistoryChart';

interface OverviewResponse {
  stats: {
    events: number;
    challenges: number;
    teams: number;
    solves: number;
    submissions: number;
  };
  runtime: {
    databaseMode: string;
    cacheMode: string;
  };
}

interface Props {
  events: EventItem[];
  selectedEventId: string;
  onSelectEvent: (id: string) => void;
}

export function DashboardPage({ events, selectedEventId, onSelectEvent }: Props) {
  const { playSfx } = useAudio();
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [scoreboard, setScoreboard] = useState<ScoreboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [liveFlash, setLiveFlash] = useState<string | null>(null);
  const [rankDeltas, setRankDeltas] = useState<Record<string, number>>({});
  const prevRanksRef = useRef<Record<string, number>>({});

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const ov = await apiRequest<OverviewResponse>('/api/admin/overview');
        if (active) setOverview(ov);
      } catch {
        // Handled smoothly
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedEventId) {
      setScoreboard(null);
      setLoading(false);
      return;
    }

    let active = true;
    prevRanksRef.current = {};
    setRankDeltas({});
    setLoading(true);
    apiRequest<{ scoreboard: ScoreboardPayload }>(`/api/events/${selectedEventId}/scoreboard`)
      .then((res) => {
        if (active) {
          setScoreboard(res.scoreboard);
          const initialRanks: Record<string, number> = {};
          for (const row of res.scoreboard.standings) {
            initialRanks[row.teamId] = row.rank;
          }
          prevRanksRef.current = initialRanks;
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });

    const disconnect = connectEventSocket(selectedEventId, (payload) => {
      const deltas: Record<string, number> = {};
      const nextMap: Record<string, number> = {};
      for (const row of payload.scoreboard.standings) {
        const prev = prevRanksRef.current[row.teamId];
        if (prev && prev > row.rank) {
          deltas[row.teamId] = prev - row.rank;
        }
        nextMap[row.teamId] = row.rank;
      }
      prevRanksRef.current = nextMap;
      if (Object.keys(deltas).length > 0) {
        setRankDeltas(deltas);
        setTimeout(() => setRankDeltas({}), 4000);
      }

      setScoreboard(payload.scoreboard);
      if (payload.latestSolve) {
        playSfx('success');
        setLiveFlash(
          `${payload.latestSolve.teamName} captured ${payload.latestSolve.challengeTitle} (+${payload.latestSolve.pointsAwarded} pts)`,
        );
        setTimeout(() => setLiveFlash(null), 5000);
      }
      apiRequest<OverviewResponse>('/api/admin/overview')
        .then((ov) => setOverview(ov))
        .catch(() => {});
    });

    return () => {
      active = false;
      disconnect();
    };
  }, [selectedEventId, playSfx]);

  const activeEvent = events.find((e) => e.id === selectedEventId) ?? null;

  return (
    <div style={{ display: 'grid', gap: '1.2rem' }}>
      {/* Top Event Selector & Telemetry Banner */}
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: '1.35rem' }}>Bridge Overview</h1>
            {activeEvent && <StatusBadge status={activeEvent.status} />}
            {overview && (
              <span
                className="font-mono"
                style={{
                  fontSize: '0.74rem',
                  color: 'var(--visor-cyan)',
                  background: 'rgba(92, 225, 230, 0.1)',
                  border: '1px solid rgba(92, 225, 230, 0.35)',
                  borderRadius: 999,
                  padding: '0.2rem 0.6rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                }}
              >
                <Database size={12} />
                {overview.runtime.databaseMode} • {overview.runtime.cacheMode}
              </span>
            )}
          </div>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            Real-time competition telemetry powered by Redis Sorted Sets &amp; Socket.io
          </p>
        </div>

        <div style={{ minWidth: 240 }}>
          <label className="console-label" htmlFor="dash-event-select">
            Monitored Mission
          </label>
          <select
            id="dash-event-select"
            className="console-select"
            value={selectedEventId}
            onChange={(e) => onSelectEvent(e.target.value)}
          >
            {events.map((evt) => (
              <option key={evt.id} value={evt.id}>
                {evt.name} ({evt.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      {liveFlash && (
        <div
          role="status"
          className="feedback-celebrate"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.6rem',
            padding: '0.75rem 1rem',
            background: 'rgba(42, 211, 122, 0.15)',
            border: '2px solid var(--reactor-green)',
            borderRadius: 14,
            fontWeight: 700,
          }}
        >
          <Radio size={18} color="var(--reactor-green)" />
          <span>LIVE CAPTURE: {liveFlash}</span>
        </div>
      )}

      {/* Stat Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
          gap: '0.9rem',
        }}
      >
        {[
          { label: 'Total Events', value: overview?.stats.events ?? events.length, icon: Trophy, color: 'var(--visor-cyan)' },
          { label: 'Active Challenges', value: overview?.stats.challenges ?? 0, icon: Flag, color: 'var(--caution-amber)' },
          { label: 'Registered Crews', value: overview?.stats.teams ?? 0, icon: Users, color: '#a78bfa' },
          { label: 'Verified Solves', value: overview?.stats.solves ?? 0, icon: Activity, color: 'var(--reactor-green)' },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="console-panel" style={{ padding: '1rem 1.1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', fontWeight: 700 }}>
                  {card.label}
                </span>
                <Icon size={18} color={card.color} />
              </div>
              <div className="font-display" style={{ fontSize: '1.8rem', fontWeight: 700, marginTop: '0.35rem', color: card.color }}>
                {card.value}
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Progression Graph */}
      <ScoreHistoryChart
        series={scoreboard?.history ?? []}
        title={activeEvent ? `${activeEvent.name} — Live Crew Trajectory` : 'Mission Trajectory'}
      />

      {/* Standings + Recent Activity */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1rem' }}>
        <section className="console-panel" style={{ padding: '1.1rem 1.2rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.8rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.08rem' }}>Live Crew Standings</h2>
            <span className="font-mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              {scoreboard?.cacheSource ?? 'syncing'}
            </span>
          </div>

          {loading ? (
            <div style={{ color: 'var(--text-muted)', padding: '1rem 0' }}>Loading standings...</div>
          ) : !scoreboard || scoreboard.standings.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', padding: '1rem 0' }}>No crews registered for this mission yet.</div>
          ) : (
            <div style={{ display: 'grid', gap: '0.55rem' }}>
              {scoreboard.standings.map((row) => {
                const climbed = rankDeltas[row.teamId];
                return (
                  <div
                    key={row.teamId}
                    className={`console-panel-raised ${climbed ? 'row-rank-up' : ''}`}
                    style={{
                      padding: '0.6rem 0.85rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.75rem',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <span
                        className="font-mono"
                        style={{
                          width: 28,
                          fontWeight: 700,
                          color: row.rank === 1 ? 'var(--caution-amber)' : 'var(--text-muted)',
                        }}
                      >
                        #{row.rank}
                      </span>
                      <CrewAvatar color={row.suitColor} size={30} badge={row.rank === 1 ? 'crown' : null} />
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.94rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <span>{row.teamName}</span>
                          {climbed && (
                            <span
                              className="font-mono"
                              style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                color: 'var(--reactor-green)',
                                background: 'rgba(42, 211, 122, 0.16)',
                                padding: '0.08rem 0.4rem',
                                borderRadius: 999,
                              }}
                            >
                              ▲ +{climbed}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          {row.solveCount} solves • {row.memberCount} operative{row.memberCount === 1 ? '' : 's'}
                        </div>
                      </div>
                    </div>
                    <div className="font-mono" style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--visor-cyan)' }}>
                      {row.score} pts
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="console-panel" style={{ padding: '1.1rem 1.2rem' }}>
          <h2 style={{ margin: '0 0 0.8rem', fontSize: '1.08rem' }}>Recent Flag Captures</h2>
          {!scoreboard || scoreboard.recentActivity.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', padding: '1rem 0' }}>No verified captures yet.</div>
          ) : (
            <div style={{ display: 'grid', gap: '0.55rem' }}>
              {scoreboard.recentActivity.slice(0, 8).map((act) => (
                <div
                  key={act.solveId}
                  style={{
                    background: 'var(--hull-surface)',
                    border: '1.5px solid var(--console-border)',
                    borderRadius: 12,
                    padding: '0.6rem 0.8rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.7rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <CrewAvatar color={act.suitColor} size={26} />
                    <div>
                      <div style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                        {act.teamName}{' '}
                        <span style={{ fontWeight: 500, color: 'var(--text-secondary)' }}>
                          ({act.solverUsername})
                        </span>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {act.challengeTitle} • {act.category}
                        {act.isFirstBlood && (
                          <span style={{ color: 'var(--emergency-red)', fontWeight: 700, marginLeft: '0.45rem' }}>
                            FIRST BLOOD
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="font-mono" style={{ color: 'var(--reactor-green)', fontWeight: 700, fontSize: '0.86rem' }}>
                      +{act.points}
                    </div>
                    <div className="font-mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      {new Date(act.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
