import { useEffect, useRef, useState } from 'react';
import { Radio, Trophy } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAudio } from '../lib/audio';
import { connectEventSocket } from '../lib/socket';
import type { EventItem, ScoreboardPayload, TeamDetails } from '../lib/types';
import { CrewAvatar } from '../components/CrewAvatar';
import { CountdownBanner } from '../components/CountdownBanner';
import { ScoreHistoryChart } from '../components/ScoreHistoryChart';

interface Props {
  event: EventItem | null;
}

export function ScoreboardPage({ event }: Props) {
  const { playSfx } = useAudio();
  const [scoreboard, setScoreboard] = useState<ScoreboardPayload | null>(null);
  const [myTeamId, setMyTeamId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [liveToast, setLiveToast] = useState<string | null>(null);
  const [rankDeltas, setRankDeltas] = useState<Record<string, number>>({});
  const prevRanksRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!event) {
      setScoreboard(null);
      setLoading(false);
      return;
    }

    let active = true;
    prevRanksRef.current = {};
    setRankDeltas({});
    setLoading(true);
    Promise.all([
      apiRequest<{ scoreboard: ScoreboardPayload }>(`/api/events/${event.id}/scoreboard`),
      apiRequest<{ team: TeamDetails | null }>(`/api/events/${event.id}/teams/me`).catch(() => ({
        team: null,
      })),
    ])
      .then(([sbRes, teamRes]) => {
        if (active) {
          setScoreboard(sbRes.scoreboard);
          setMyTeamId(teamRes.team?.id ?? null);
          const initialRanks: Record<string, number> = {};
          for (const row of sbRes.scoreboard.standings) {
            initialRanks[row.teamId] = row.rank;
          }
          prevRanksRef.current = initialRanks;
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const disconnect = connectEventSocket(event.id, (payload) => {
      const nextStandings = payload.scoreboard.standings;
      const deltas: Record<string, number> = {};
      const nextMap: Record<string, number> = {};
      for (const row of nextStandings) {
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
        setLiveToast(
          `${payload.latestSolve.teamName} captured ${payload.latestSolve.challengeTitle} (+${payload.latestSolve.pointsAwarded} pts)`,
        );
        setTimeout(() => setLiveToast(null), 5000);
      }
    });

    return () => {
      active = false;
      disconnect();
    };
  }, [event, playSfx]);

  if (!event) {
    return (
      <div className="console-panel" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
        Select a mission in the Lobby to inspect live standings.
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: '1.15rem' }}>
      <CountdownBanner event={event} />

      {liveToast && (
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
          <span>SCOREBOARD UPDATE: {liveToast}</span>
        </div>
      )}

      <ScoreHistoryChart
        series={scoreboard?.history ?? []}
        title={`${event.name} — Live Crew Progression`}
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
        <section className="console-panel" style={{ padding: '1.15rem 1.2rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.8rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Trophy size={18} color="var(--caution-amber)" />
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Crew Standings</h2>
            </div>
            <span className="font-mono" style={{ fontSize: '0.74rem', color: 'var(--reactor-green)' }}>
              LIVE SOCKET • {scoreboard?.cacheSource ?? 'redis'}
            </span>
          </div>

          {loading ? (
            <div style={{ color: 'var(--text-muted)', padding: '1rem 0' }}>Loading scoreboard...</div>
          ) : !scoreboard || scoreboard.standings.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', padding: '1rem 0' }}>No crews scored yet.</div>
          ) : (
            <div style={{ display: 'grid', gap: '0.55rem' }}>
              {scoreboard.standings.map((row) => {
                const isMine = row.teamId === myTeamId;
                const climbed = rankDeltas[row.teamId];
                return (
                  <div
                    key={row.teamId}
                    className={`console-panel-raised ${climbed ? 'row-rank-up' : ''}`}
                    style={{
                      padding: '0.65rem 0.85rem',
                      borderColor: isMine ? 'var(--visor-cyan)' : climbed ? 'var(--reactor-green)' : 'var(--console-border)',
                      background: isMine ? 'rgba(92, 225, 230, 0.12)' : 'var(--console-raised)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.75rem',
                      transition: 'transform 220ms ease, border-color 220ms ease',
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
                      <CrewAvatar color={row.suitColor} size={32} badge={row.rank === 1 ? 'crown' : null} />
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <span>{row.teamName}</span>
                          {isMine && (
                            <span style={{ fontSize: '0.72rem', color: 'var(--visor-cyan)' }}>
                              (YOUR CREW)
                            </span>
                          )}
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
                          {row.solveCount} solves
                          {row.firstBloodCount > 0 ? ` • ${row.firstBloodCount} first blood` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="font-mono" style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--visor-cyan)' }}>
                      {row.score}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="console-panel" style={{ padding: '1.15rem 1.2rem' }}>
          <h2 style={{ margin: '0 0 0.8rem', fontSize: '1.1rem' }}>Recent Flag Captures</h2>
          {!scoreboard || scoreboard.recentActivity.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', padding: '1rem 0' }}>
              No captures logged yet. Be the first to claim a sector flag!
            </div>
          ) : (
            <div style={{ display: 'grid', gap: '0.55rem' }}>
              {scoreboard.recentActivity.slice(0, 10).map((act) => (
                <div
                  key={act.solveId}
                  style={{
                    background: 'var(--hull-surface)',
                    border: '1.5px solid var(--console-border)',
                    borderRadius: 12,
                    padding: '0.6rem 0.85rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.65rem',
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
