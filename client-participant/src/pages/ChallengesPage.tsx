import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Search, Users } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';
import { connectEventSocket } from '../lib/socket';
import type { ChallengeItem, EventItem, FlagSubmitResponse, TeamDetails } from '../lib/types';
import { CountdownBanner } from '../components/CountdownBanner';
import { ShipMapNav } from '../components/ShipMapNav';
import { ChallengeCard } from '../components/ChallengeCard';
import { ChallengeModal } from '../components/ChallengeModal';

interface Props {
  event: EventItem | null;
}

export function ChallengesPage({ event }: Props) {
  const [challenges, setChallenges] = useState<ChallengeItem[]>([]);
  const [team, setTeam] = useState<TeamDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [search, setSearch] = useState('');
  const [hideSolved, setHideSolved] = useState(false);
  const [activeChallenge, setActiveChallenge] = useState<ChallengeItem | null>(null);

  const loadChallenges = useCallback(async () => {
    if (!event) {
      setChallenges([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setLockedUntil(null);

    try {
      const res = await apiRequest<{
        challenges: ChallengeItem[];
        team: TeamDetails | null;
      }>(`/api/events/${event.id}/challenges`);
      setChallenges(res.challenges);
      setTeam(res.team);
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.code === 'EVENT_NOT_STARTED') {
        setLockedUntil(apiErr.startsAt ?? event.startTime);
        setChallenges([]);
      } else {
        setError(apiErr.message);
      }
    } finally {
      setLoading(false);
    }
  }, [event]);

  useEffect(() => {
    void loadChallenges();
  }, [loadChallenges]);

  // Listen for live solves from teammates or competitors
  useEffect(() => {
    if (!event) return;
    const disconnect = connectEventSocket(event.id, (payload) => {
      if (payload.latestSolve) {
        // Refresh challenge state cleanly so points & shared team solve flags stay exact
        void loadChallenges();
      }
    });
    return disconnect;
  }, [event, loadChallenges]);

  if (!event) {
    return (
      <div className="console-panel" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
        Select a mission from the Lobby first.
      </div>
    );
  }

  const handleSolved = (_challengeId: string, _res: FlagSubmitResponse) => {
    void loadChallenges().then(() => {
      setActiveChallenge((prev) => prev);
    });
  };

  const filtered = challenges.filter((c) => {
    if (selectedCategory !== 'ALL' && c.category !== selectedCategory) return false;
    if (hideSolved && c.solvedByTeam) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return c.title.toLowerCase().includes(q) || c.category.toLowerCase().includes(q);
    }
    return true;
  });

  // Sync active modal item with latest state
  const modalChallenge = activeChallenge
    ? challenges.find((c) => c.id === activeChallenge.id) ?? activeChallenge
    : null;

  return (
    <div style={{ display: 'grid', gap: '1.1rem' }}>
      <CountdownBanner event={event} />

      {lockedUntil ? (
        <div className="console-panel" style={{ padding: '2.4rem 1.5rem', textAlign: 'center', display: 'grid', gap: '0.75rem', justifyItems: 'center' }}>
          <Lock size={38} color="var(--caution-amber)" />
          <h2 style={{ margin: 0, fontSize: '1.35rem' }}>Airlock Sealed Until Launch</h2>
          <p style={{ margin: 0, maxWidth: 480, color: 'var(--text-secondary)', fontSize: '0.94rem' }}>
            Server authorization enforces mission start timing. Tasks and attachments unlock automatically at{' '}
            <span className="font-mono" style={{ color: 'var(--caution-amber)' }}>
              {new Date(lockedUntil).toLocaleString()}
            </span>
            .
          </p>
          <Link to="/team" className="btn-console btn-amber">
            <Users size={16} />
            Prepare Your Crew in Advance
          </Link>
        </div>
      ) : (
        <>
          {!team && !loading && (
            <div
              className="console-panel-raised"
              style={{
                padding: '0.8rem 1.05rem',
                borderColor: 'var(--caution-amber)',
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
              }}
            >
              <span style={{ fontSize: '0.9rem' }}>
                You haven&apos;t joined a crew for this mission yet. Form a crew or launch solo before submitting flags.
              </span>
              <Link to="/team" className="btn-console btn-amber" style={{ padding: '0.42rem 0.85rem', fontSize: '0.82rem' }}>
                Go to Crew Bay
              </Link>
            </div>
          )}

          <ShipMapNav
            challenges={challenges}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
          />

          {/* Search & Toggle Bar */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: '1 1 240px' }}>
              <Search
                size={16}
                color="var(--text-muted)"
                style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }}
              />
              <input
                aria-label="Search challenges"
                className="console-input"
                style={{ paddingLeft: '2.2rem' }}
                placeholder="Search tasks by title or sector..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.58rem 0.9rem',
                background: 'var(--console-panel)',
                border: '2px solid var(--console-border)',
                borderRadius: 12,
                cursor: 'pointer',
                fontSize: '0.86rem',
                fontWeight: 600,
              }}
            >
              <input
                type="checkbox"
                checked={hideSolved}
                onChange={(e) => setHideSolved(e.target.checked)}
              />
              Hide Cleared
            </label>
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
              Scanning ship sectors...
            </div>
          ) : filtered.length === 0 ? (
            <div className="console-panel" style={{ padding: '2.2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
              No matching tasks found in this sector.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(295px, 1fr))', gap: '0.95rem' }}>
              {filtered.map((ch) => (
                <ChallengeCard key={ch.id} challenge={ch} onOpen={setActiveChallenge} />
              ))}
            </div>
          )}
        </>
      )}

      {modalChallenge && (
        <ChallengeModal
          eventId={event.id}
          eventEnded={event.status === 'ENDED'}
          challenge={modalChallenge}
          team={team}
          onClose={() => setActiveChallenge(null)}
          onTeamJoined={(newTeam) => setTeam(newTeam)}
          onSolved={handleSolved}
        />
      )}
    </div>
  );
}
