import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Compass, Flag, LogOut, Trophy, Users } from 'lucide-react';
import { AuthProvider, useAuth } from './lib/auth';
import { AudioProvider } from './lib/audio';
import { apiRequest } from './lib/api';
import type { EventItem } from './lib/types';
import { CrewAvatar } from './components/CrewAvatar';
import { AudioControl } from './components/AudioControl';
import { SpaceBackdrop } from './components/SpaceBackdrop';
import { AuthPage } from './pages/AuthPage';
import { LobbyPage } from './pages/LobbyPage';
import { ChallengesPage } from './pages/ChallengesPage';
import { TeamPage } from './pages/TeamPage';
import { ScoreboardPage } from './pages/ScoreboardPage';

function ParticipantShell() {
  const { user, loading, logout } = useAuth();
  const location = useLocation();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');

  const refreshEvents = useCallback(async () => {
    const res = await apiRequest<{ events: EventItem[] }>('/api/events');
    setEvents(res.events);
    setSelectedEventId((prev) => {
      if (prev && res.events.some((e) => e.id === prev)) return prev;
      return res.events.find((e) => e.status === 'LIVE')?.id ?? res.events[0]?.id ?? '';
    });
  }, []);

  useEffect(() => {
    if (user) {
      void refreshEvents();
    }
  }, [user, refreshEvents]);

  if (loading) {
    return (
      <div className="app-foreground" style={{ display: 'grid', placeItems: 'center', color: 'var(--text-secondary)' }}>
        Booting Crew Terminal...
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  const selectedEvent = events.find((e) => e.id === selectedEventId) ?? null;

  const navItems = [
    { to: '/', label: 'Lobby', icon: Compass },
    { to: '/challenges', label: 'Tasks', icon: Flag },
    { to: '/team', label: 'Crew', icon: Users },
    { to: '/scoreboard', label: 'Scoreboard', icon: Trophy },
  ];

  return (
    <div className="app-foreground">
      <header
        style={{
          background: 'rgba(13, 20, 34, 0.94)',
          backdropFilter: 'blur(8px)',
          borderBottom: '2px solid var(--console-border)',
          padding: '0.7rem 1.25rem',
          position: 'sticky',
          top: 0,
          zIndex: 40,
        }}
      >
        <div
          style={{
            maxWidth: 1280,
            margin: '0 auto',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <CrewAvatar color={user.suitColor} size={38} />
            <div>
              <div className="font-display" style={{ fontWeight: 700, fontSize: '1.16rem', lineHeight: 1.1 }}>
                CTF-Builder <span style={{ color: 'var(--visor-cyan)' }}>TERMINAL</span>
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Operative: {user.username}
              </div>
            </div>
          </div>

          <nav aria-label="Participant navigation" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className="nav-pill"
                  style={({ isActive }) => ({
                    borderColor: isActive ? 'var(--visor-cyan)' : 'var(--console-border)',
                    background: isActive ? 'rgba(92, 225, 230, 0.16)' : 'var(--console-raised)',
                    color: isActive ? 'var(--visor-cyan)' : 'var(--text-primary)',
                  })}
                >
                  <Icon size={15} />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
            <AudioControl />
            {events.length > 0 && (
              <select
                aria-label="Active mission"
                className="console-select"
                style={{ width: 'auto', padding: '0.42rem 0.7rem', fontSize: '0.82rem' }}
                value={selectedEventId}
                onChange={(e) => setSelectedEventId(e.target.value)}
              >
                {events.map((evt) => (
                  <option key={evt.id} value={evt.id}>
                    {evt.name} ({evt.status})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="btn-console"
              style={{ padding: '0.45rem 0.8rem', fontSize: '0.82rem' }}
              onClick={logout}
            >
              <LogOut size={15} />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main style={{ flex: 1, width: '100%', maxWidth: 1280, margin: '0 auto', padding: '1.25rem' }}>
        <div key={location.pathname} className="page-enter">
          <Routes>
            <Route
              path="/"
              element={
                <LobbyPage
                  events={events}
                  selectedEvent={selectedEvent}
                  onSelectEvent={setSelectedEventId}
                />
              }
            />
            <Route path="/challenges" element={<ChallengesPage event={selectedEvent} />} />
            <Route path="/team" element={<TeamPage event={selectedEvent} />} />
            <Route path="/scoreboard" element={<ScoreboardPage event={selectedEvent} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </main>
    </div>
  );
}

export function App() {
  return (
    <AudioProvider>
      <SpaceBackdrop accent="cyan" />
      <BrowserRouter>
        <AuthProvider>
          <ParticipantShell />
        </AuthProvider>
      </BrowserRouter>
    </AudioProvider>
  );
}

export default App;
