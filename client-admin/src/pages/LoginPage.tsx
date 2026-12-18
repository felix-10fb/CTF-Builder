import React, { useState } from 'react';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import { CrewAvatar } from '../components/CrewAvatar';
import { AudioControl } from '../components/AudioControl';
import { ShipArrivalOverlay } from '../components/ShipArrivalOverlay';
import { useAuth } from '../lib/auth';
import { useAudio } from '../lib/audio';

export function LoginPage() {
  const { login } = useAuth();
  const { playSfx } = useAudio();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await login(email.trim(), password);
      playSfx('success');
    } catch (err) {
      playSfx('error');
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const fillDevAdmin = () => {
    setEmail('commander@ctfbuilder.dev');
    setPassword('Commander!2026');
  };

  return (
    <>
      <ShipArrivalOverlay variant="command" />

      <div style={{ position: 'fixed', top: '1rem', right: '1rem', zIndex: 10 }}>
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
          style={{ width: '100%', maxWidth: 460, padding: '1.8rem' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', marginBottom: '1.2rem' }}>
            <CrewAvatar color="yellow" size={54} badge="commander" title="Organizer Commander" />
            <div>
              <div
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  color: 'var(--caution-amber)',
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                }}
              >
                CTF-Builder • Bridge Control
              </div>
              <h1 style={{ margin: 0, fontSize: '1.62rem' }}>Organizer Console</h1>
            </div>
          </div>

          <p style={{ margin: '0 0 1.25rem', color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
            Authenticate with an organizer account to configure missions, author challenges, and monitor live captures.
          </p>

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

          <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '0.95rem' }}>
            <div>
              <label className="console-label" htmlFor="admin-email">
                Commander Email
              </label>
              <input
                id="admin-email"
                type="email"
                className="console-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="commander@ctfbuilder.dev"
                required
              />
            </div>
            <div>
              <label className="console-label" htmlFor="admin-password">
                Passkey
              </label>
              <input
                id="admin-password"
                type="password"
                className="console-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                required
              />
            </div>

            <button type="submit" className="btn-console btn-amber" disabled={submitting} style={{ marginTop: '0.3rem' }}>
              <ShieldCheck size={18} />
              {submitting ? 'Verifying Clearance...' : 'Unlock Command Console'}
            </button>
          </form>

          <div
            style={{
              marginTop: '1.3rem',
              paddingTop: '1rem',
              borderTop: '1.5px solid var(--console-border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.75rem',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Local dev account: <span className="font-mono">commander@ctfbuilder.dev</span>
            </div>
            <button
              type="button"
              className="btn-console"
              style={{ padding: '0.35rem 0.7rem', fontSize: '0.78rem' }}
              onClick={fillDevAdmin}
            >
              Fill Dev Demo
            </button>
          </div>
        </div>
      </main>
    </>
  );
}
