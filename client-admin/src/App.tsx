import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { CalendarClock, Flag, LayoutDashboard, LogOut, ShieldAlert } from 'lucide-react';
import { AuthProvider, useAuth } from './lib/auth';
import { AudioProvider } from './lib/audio';
import { apiRequest } from './lib/api';
import type { EventItem } from './lib/types';
import { CrewAvatar } from './components/CrewAvatar';
import { AudioControl } from './components/AudioControl';
import { SpaceBackdrop } from './components/SpaceBackdrop';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { EventsPage } from './pages/EventsPage';
import { ChallengesPage } from './pages/ChallengesPage';
import { SubmissionsPage } from './pages/SubmissionsPage';

function AdminShell() {
  const { user, loading, logout } = useAuth();
  const location = useLocation();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');

  const refreshEvents = useCallback(async () => {
    if (!user) return;
    const res = await apiRequest<{ events: EventItem[] }>('/api/admin/events');
    setEvents(res.events);
    setSelectedEventId((prev) => {
      if (prev && res.events.some((e) => e.id === prev)) return prev;
      return res.events.find((e) => e.status === 'LIVE')?.id ?? res.events[0]?.id ?? '';
    });
  }, [user]);

  useEffect(() => {
    if (user) {
      void refreshEvents();
    }
  }, [user, refreshEvents]);

  if (loading) {
    return (
      <div className="app-foreground" style={{ display: 'grid', placeItems: 'center', color: 'var(--text-secondary)' }}>
        Initializing Command Console...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const navItems = [
    { to: '/', label: 'Bridge', icon: LayoutDashboard },
    { to: '/events', label: 'Missions', icon: CalendarClock },
    { to: '/challenges', label: 'Challenges', icon: Flag },
    { to: '/submissions', label: 'Audit Log', icon: ShieldAlert },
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
            <CrewAvatar color={user.suitColor} size={38} badge="commander" />
            <div>
              <div className="font-display" style={{ fontWeight: 700, fontSize: '1.16rem', lineHeight: 1.1 }}>
                CTF-Builder <span style={{ color: 'var(--caution-amber)' }}>COMMAND</span>
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Organizer CMS • {user.username}
              </div>
            </div>
          </div>

          <nav aria-label="Organizer navigation" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className="nav-pill"
                  style={({ isActive }) => ({
                    borderColor: isActive ? 'var(--caution-amber)' : 'var(--console-border)',
                    background: isActive ? 'rgba(255, 176, 32, 0.16)' : 'var(--console-raised)',
                    color: isActive ? 'var(--caution-amber)' : 'var(--text-primary)',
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
                <DashboardPage
                  events={events}
                  selectedEventId={selectedEventId}
                  onSelectEvent={setSelectedEventId}
                />
              }
            />
            <Route
              path="/events"
              element={
                <EventsPage
                  events={events}
                  onRefreshEvents={refreshEvents}
                  onSelectEvent={setSelectedEventId}
                />
              }
            />
            <Route
              path="/challenges"
              element={
                <ChallengesPage
                  events={events}
                  selectedEventId={selectedEventId}
                  onSelectEvent={setSelectedEventId}
                />
              }
            />
            <Route
              path="/submissions"
              element={
                <SubmissionsPage
                  events={events}
                  selectedEventId={selectedEventId}
                  onSelectEvent={setSelectedEventId}
                />
              }
            />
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
      <SpaceBackdrop accent="amber" />
      <BrowserRouter>
        <AuthProvider>
          <AdminShell />
        </AuthProvider>
      </BrowserRouter>
    </AudioProvider>
  );
}
export default App;
