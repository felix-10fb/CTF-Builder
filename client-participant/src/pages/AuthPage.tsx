import React, { useState } from 'react';
import { AlertTriangle, LogIn, UserPlus } from 'lucide-react';
import { CrewAvatar, getSuitHex, SUIT_OPTIONS } from '../components/CrewAvatar';
import { AudioControl } from '../components/AudioControl';
import { ShipArrivalOverlay } from '../components/ShipArrivalOverlay';
import { useAuth } from '../lib/auth';
import { useAudio } from '../lib/audio';

export function AuthPage() {
  const { login, register } = useAuth();
  const { playSfx } = useAudio();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [suitColor, setSuitColor] = useState<string>('cyan');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (mode === 'login') {
        await login(email.trim(), password);
      } else {
        await register({
          username: username.trim(),
          email: email.trim(),
          password,
          suitColor,
        });
      }
      playSfx('success');
    } catch (err) {
      playSfx('error');
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const fillPlayer = (which: 1 | 2) => {
    setMode('login');
    setEmail(which === 1 ? 'player1@ctfbuilder.dev' : 'player2@ctfbuilder.dev');
    setPassword('Crewmate!2026');
  };

  return (
    <>
      <ShipArrivalOverlay variant="crew" />

      <div
        style={{
          position: 'fixed',
          top: '1rem',
          right: '1rem',
          zIndex: 10,
        }}
      >
        <AudioControl />
      </div>

      <main
        className="app-foreground"
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '4.5rem 1.25rem 1.5rem',
        }}
      >
        <div
          className="console-panel modal-card-enter"
          style={{ width: '100%', maxWidth: 480, padding: '1.75rem' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', marginBottom: '1rem' }}>
            <CrewAvatar color={mode === 'register' ? suitColor : 'red'} size={56} />
            <div>
              <div
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  color: 'var(--visor-cyan)',
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                }}
              >
                CTF-Builder • Crew Terminal
              </div>
              <h1 style={{ margin: 0, fontSize: '1.62rem' }}>
                {mode === 'login' ? 'Board the Ship' : 'Enlist New Operative'}
              </h1>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '1.15rem' }}>
            <button
              type="button"
              className={`btn-console ${mode === 'login' ? 'btn-primary' : ''}`}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              <LogIn size={16} />
              Sign In
            </button>
            <button
              type="button"
              className={`btn-console ${mode === 'register' ? 'btn-primary' : ''}`}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
            >
              <UserPlus size={16} />
              Register
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="feedback-shake"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.55rem',
                background: 'rgba(255, 77, 90, 0.14)',
                border: '1.5px solid var(--emergency-red)',
                color: '#ffd6da',
                borderRadius: 12,
                padding: '0.7rem 0.9rem',
                marginBottom: '1rem',
                fontSize: '0.88rem',
              }}
            >
              <AlertTriangle size={17} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '0.9rem' }}>
            {mode === 'register' && (
              <>
                <div>
                  <label className="console-label" htmlFor="reg-username">
                    Crew Callsign
                  </label>
                  <input
                    id="reg-username"
                    className="console-input"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="CyanPacket"
                    required
                  />
                </div>

                <div>
                  <span className="console-label">Select Suit Color</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                    {SUIT_OPTIONS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Suit color ${c}`}
                        onClick={() => setSuitColor(c)}
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 9,
                          background: getSuitHex(c),
                          border: suitColor === c ? '3px solid #ffffff' : '2px solid #060a12',
                          cursor: 'pointer',
                          transition: 'transform 120ms ease',
                          transform: suitColor === c ? 'scale(1.1)' : 'scale(1)',
                        }}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="console-label" htmlFor="auth-email">
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                className="console-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="player1@ctfbuilder.dev"
                required
              />
            </div>

            <div>
              <label className="console-label" htmlFor="auth-password">
                Passkey
              </label>
              <input
                id="auth-password"
                type="password"
                className="console-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
            </div>

            <button type="submit" className="btn-console btn-success" disabled={submitting} style={{ marginTop: '0.25rem' }}>
              {submitting
                ? 'Authenticating...'
                : mode === 'login'
                  ? 'Enter Mission Deck'
                  : 'Create Operative Account'}
            </button>
          </form>

          <div
            style={{
              marginTop: '1.25rem',
              paddingTop: '1rem',
              borderTop: '1.5px solid var(--console-border)',
              display: 'grid',
              gap: '0.5rem',
            }}
          >
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Local development demo crew accounts (both on <strong>Red Squadron</strong>):
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn-console"
                style={{ fontSize: '0.78rem', padding: '0.38rem 0.7rem' }}
                onClick={() => fillPlayer(1)}
              >
                Demo Player 1 (RedVisor)
              </button>
              <button
                type="button"
                className="btn-console"
                style={{ fontSize: '0.78rem', padding: '0.38rem 0.7rem' }}
                onClick={() => fillPlayer(2)}
              >
                Demo Player 2 (CyanPulse)
              </button>
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
