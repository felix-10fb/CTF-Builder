import React, { useState } from 'react';
import { Calendar, CheckCircle2, Palette, Rocket, Shield, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAudio } from '../lib/audio';
import type { EventItem, ScoringMode } from '../lib/types';

interface Props {
  initialEvent?: EventItem | null;
  onClose: () => void;
  onSaved: (event: EventItem) => void;
}

const MOTIFS = [
  { id: 'skeld', label: 'Skeld Orbital', desc: 'Classic reactor & comms hull motif' },
  { id: 'mira', label: 'Mira Spire', desc: 'High-altitude skybridge telemetry' },
  { id: 'polus', label: 'Polus Outpost', desc: 'Cryo research & seismic labs' },
  { id: 'airship', label: 'Airship Deck', desc: 'Multi-vault tactical cruiser' },
] as const;

const THEME_SWATCHES = ['#5CE1E6', '#2AD37A', '#FFB020', '#FF6B6B', '#A78BFA', '#FB923C'];

function toLocalDatetimeInput(iso: string): string {
  const d = new Date(iso);
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60_000);
  return local.toISOString().slice(0, 16);
}

export function EventWizard({ initialEvent, onClose, onSaved }: Props) {
  const { playSfx } = useAudio();
  const isEditing = Boolean(initialEvent);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const now = Date.now();
  const [name, setName] = useState(initialEvent?.name ?? '');
  const [slug, setSlug] = useState(initialEvent?.slug ?? '');
  const [tagline, setTagline] = useState(initialEvent?.tagline ?? '');
  const [description, setDescription] = useState(
    initialEvent?.description ??
      'Coordinate with your crew, capture sector flags, and defend the ship leaderboard.',
  );
  const [startLocal, setStartLocal] = useState(
    initialEvent
      ? toLocalDatetimeInput(initialEvent.startTime)
      : toLocalDatetimeInput(new Date(now).toISOString()),
  );
  const [endLocal, setEndLocal] = useState(
    initialEvent
      ? toLocalDatetimeInput(initialEvent.endTime)
      : toLocalDatetimeInput(new Date(now + 48 * 3600 * 1000).toISOString()),
  );
  const [isPublished, setIsPublished] = useState(initialEvent?.isPublished ?? true);
  const [scoringMode, setScoringMode] = useState<ScoringMode>(initialEvent?.scoringMode ?? 'dynamic');
  const [themeColor, setThemeColor] = useState(initialEvent?.themeColor ?? '#5CE1E6');
  const [bannerMotif, setBannerMotif] = useState<'skeld' | 'mira' | 'polus' | 'airship'>(
    initialEvent?.bannerMotif ?? 'skeld',
  );
  const [maxTeamSize, setMaxTeamSize] = useState(initialEvent?.maxTeamSize ?? 4);

  const applyWindowPreset = (delayHours: number, durationHours: number) => {
    const startMs = Date.now() + delayHours * 3600 * 1000;
    const endMs = startMs + durationHours * 3600 * 1000;
    setStartLocal(toLocalDatetimeInput(new Date(startMs).toISOString()));
    setEndLocal(toLocalDatetimeInput(new Date(endMs).toISOString()));
  };

  const validateStep = (targetStep: number): boolean => {
    setError(null);
    if (targetStep >= 2) {
      if (name.trim().length < 3) {
        setError('Mission name must be at least 3 characters.');
        return false;
      }
      if (slug.trim() && !/^[a-z0-9-]+$/.test(slug.trim())) {
        setError('Slug may contain only lowercase letters, numbers, and hyphens.');
        return false;
      }
    }
    if (targetStep >= 3) {
      const s = new Date(startLocal).getTime();
      const e = new Date(endLocal).getTime();
      if (Number.isNaN(s) || Number.isNaN(e) || e <= s) {
        setError('Mission end time must be strictly after start time.');
        return false;
      }
    }
    return true;
  };

  const goToStep = (next: 1 | 2 | 3 | 4) => {
    if (next < step || validateStep(next)) {
      playSfx('step');
      setStep(next);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateStep(4)) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        ...(slug.trim() && !isEditing ? { slug: slug.trim() } : {}),
        tagline: tagline.trim(),
        description: description.trim(),
        startTime: new Date(startLocal).toISOString(),
        endTime: new Date(endLocal).toISOString(),
        isPublished,
        scoringMode,
        themeColor,
        bannerMotif,
        maxTeamSize: Number(maxTeamSize),
      };

      const res = isEditing
        ? await apiRequest<{ event: EventItem }>(`/api/admin/events/${initialEvent!.id}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          })
        : await apiRequest<{ event: EventItem }>('/api/admin/events', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      playSfx('success');
      onSaved(res.event);
    } catch (err) {
      playSfx('error');
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const steps = [
    { num: 1 as const, label: 'Identity', icon: Rocket },
    { num: 2 as const, label: 'Timing', icon: Calendar },
    { num: 3 as const, label: 'Branding', icon: Palette },
    { num: 4 as const, label: 'Launch', icon: CheckCircle2 },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-wizard-title"
      className="modal-backdrop-enter"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: 'rgba(4, 7, 13, 0.8)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
    >
      <div
        className="console-panel modal-card-enter"
        style={{
          width: '100%',
          maxWidth: 740,
          maxHeight: '92vh',
          overflowY: 'auto',
          padding: '1.4rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <div>
            <h2 id="event-wizard-title" style={{ margin: 0, fontSize: '1.3rem' }}>
              {isEditing ? `Configure Mission: ${initialEvent?.name}` : 'Launch New CTF Mission'}
            </h2>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Guided 4-step setup with server-enforced timing and branding
            </p>
          </div>
          <button type="button" className="btn-console" aria-label="Close wizard" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* Stepper Bar */}
        <div
          className="grid-4-resp"
          style={{
            gap: '0.5rem',
            marginBottom: '1.25rem',
          }}
        >
          {steps.map((s) => {
            const Icon = s.icon;
            const active = step === s.num;
            const done = step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => goToStep(s.num)}
                className="btn-console"
                style={{
                  padding: '0.55rem 0.5rem',
                  fontSize: '0.8rem',
                  background: active
                    ? 'rgba(92, 225, 230, 0.16)'
                    : done
                      ? 'rgba(42, 211, 122, 0.12)'
                      : 'var(--hull-surface)',
                  borderColor: active
                    ? 'var(--visor-cyan)'
                    : done
                      ? 'var(--reactor-green)'
                      : 'var(--console-border)',
                  color: active
                    ? 'var(--visor-cyan)'
                    : done
                      ? 'var(--reactor-green)'
                      : 'var(--text-secondary)',
                }}
              >
                <Icon size={15} />
                <span>
                  {s.num}. {s.label}
                </span>
              </button>
            );
          })}
        </div>

        {error && (
          <div
            role="alert"
            style={{
              background: 'rgba(255, 77, 90, 0.14)',
              border: '1.5px solid var(--emergency-red)',
              color: '#ffd6da',
              borderRadius: 12,
              padding: '0.7rem 0.9rem',
              marginBottom: '1rem',
              fontSize: '0.88rem',
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div key={step} className="step-enter">
          {step === 1 && (
            <div style={{ display: 'grid', gap: '1rem' }}>
              <div>
                <label className="console-label" htmlFor="evt-name">
                  Event Name *
                </label>
                <input
                  id="evt-name"
                  className="console-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Mira HQ Night Shift"
                  required
                />
              </div>
              {!isEditing && (
                <div>
                  <label className="console-label" htmlFor="evt-slug">
                    Mission Slug (optional)
                  </label>
                  <input
                    id="evt-slug"
                    className="console-input font-mono"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value.toLowerCase())}
                    placeholder="auto-generated-from-name"
                  />
                </div>
              )}
              <div>
                <label className="console-label" htmlFor="evt-tagline">
                  Short Tagline
                </label>
                <input
                  id="evt-tagline"
                  className="console-input"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="Audit rogue modules before reactor meltdown."
                />
              </div>
              <div>
                <label className="console-label" htmlFor="evt-desc">
                  Mission Briefing (Markdown supported)
                </label>
                <textarea
                  id="evt-desc"
                  className="console-textarea"
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div style={{ display: 'grid', gap: '1rem' }}>
              <div>
                <span className="console-label">Quick Window Presets</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <button
                    type="button"
                    className="btn-console"
                    style={{ fontSize: '0.8rem', padding: '0.45rem 0.75rem' }}
                    onClick={() => applyWindowPreset(0, 48)}
                  >
                    Live Now (48h)
                  </button>
                  <button
                    type="button"
                    className="btn-console"
                    style={{ fontSize: '0.8rem', padding: '0.45rem 0.75rem' }}
                    onClick={() => applyWindowPreset(1, 48)}
                  >
                    Starts in 1h (48h)
                  </button>
                  <button
                    type="button"
                    className="btn-console"
                    style={{ fontSize: '0.8rem', padding: '0.45rem 0.75rem' }}
                    onClick={() => applyWindowPreset(24, 72)}
                  >
                    Starts Tomorrow (72h)
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                <div>
                  <label className="console-label" htmlFor="evt-start">
                    Launch Time (Start)
                  </label>
                  <input
                    id="evt-start"
                    type="datetime-local"
                    className="console-input font-mono"
                    value={startLocal}
                    onChange={(e) => setStartLocal(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="console-label" htmlFor="evt-end">
                    Lockdown Time (End)
                  </label>
                  <input
                    id="evt-end"
                    type="datetime-local"
                    className="console-input font-mono"
                    value={endLocal}
                    onChange={(e) => setEndLocal(e.target.value)}
                    required
                  />
                </div>
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.7rem',
                  padding: '0.8rem 1rem',
                  background: 'var(--hull-surface)',
                  borderRadius: 12,
                  border: '2px solid var(--console-border)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>Publish Mission to Crew Terminal</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Draft events remain invisible to participants. Even when published, challenges stay sealed until Launch Time.
                  </div>
                </div>
              </label>
            </div>
          )}

          {step === 3 && (
            <div style={{ display: 'grid', gap: '1rem' }}>
              <div>
                <span className="console-label">Station Motif</span>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: '0.6rem' }}>
                  {MOTIFS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setBannerMotif(m.id)}
                      className="console-panel-raised"
                      style={{
                        textAlign: 'left',
                        padding: '0.75rem',
                        cursor: 'pointer',
                        borderColor: bannerMotif === m.id ? themeColor : 'var(--console-border)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{m.label}</div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                        {m.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                <div>
                  <span className="console-label">Visor Accent Color</span>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {THEME_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Select color ${hex}`}
                        onClick={() => setThemeColor(hex)}
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 10,
                          background: hex,
                          border: themeColor === hex ? '3px solid #ffffff' : '2px solid #060a12',
                          cursor: 'pointer',
                        }}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <label className="console-label" htmlFor="evt-max-team">
                    Max Crew Size
                  </label>
                  <input
                    id="evt-max-team"
                    type="number"
                    min={1}
                    max={20}
                    className="console-input font-mono"
                    value={maxTeamSize}
                    onChange={(e) => setMaxTeamSize(Number(e.target.value))}
                  />
                </div>
              </div>

              <div>
                <span className="console-label">Scoring Engine</span>
                <div className="grid-2-resp">
                  <button
                    type="button"
                    className="console-panel-raised"
                    onClick={() => setScoringMode('dynamic')}
                    style={{
                      padding: '0.8rem',
                      textAlign: 'left',
                      cursor: 'pointer',
                      borderColor: scoringMode === 'dynamic' ? 'var(--visor-cyan)' : 'var(--console-border)',
                    }}
                  >
                    <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>Dynamic Parabolic</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      Points decay smoothly from base to min as more teams solve.
                    </div>
                  </button>
                  <button
                    type="button"
                    className="console-panel-raised"
                    onClick={() => setScoringMode('fixed')}
                    style={{
                      padding: '0.8rem',
                      textAlign: 'left',
                      cursor: 'pointer',
                      borderColor: scoringMode === 'fixed' ? 'var(--visor-cyan)' : 'var(--console-border)',
                    }}
                  >
                    <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>Fixed Points</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      Every solve earns the exact base points configured per challenge.
                    </div>
                  </button>
                </div>
              </div>

              {/* Live Branding Preview */}
              <div
                style={{
                  padding: '0.9rem 1rem',
                  borderRadius: 14,
                  background: 'var(--hull-surface)',
                  border: `2px solid ${themeColor}`,
                }}
              >
                <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: themeColor, fontWeight: 700 }}>
                  Live Console Preview • {bannerMotif.toUpperCase()} DECK
                </div>
                <div className="font-display" style={{ fontSize: '1.15rem', fontWeight: 700, marginTop: '0.2rem' }}>
                  {name || 'Untitled Mission'}
                </div>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  {tagline || 'Mission tagline preview will appear here.'}
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="console-panel-raised" style={{ padding: '1rem', display: 'grid', gap: '0.65rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--reactor-green)', fontWeight: 700 }}>
                <Shield size={18} />
                <span>Pre-Flight Verification</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: '0.4rem 0.75rem', fontSize: '0.9rem' }}>
                <span style={{ color: 'var(--text-muted)' }}>Mission Name</span>
                <strong>{name}</strong>
                <span style={{ color: 'var(--text-muted)' }}>Window</span>
                <span className="font-mono" style={{ fontSize: '0.82rem' }}>
                  {new Date(startLocal).toLocaleString()} → {new Date(endLocal).toLocaleString()}
                </span>
                <span style={{ color: 'var(--text-muted)' }}>Visibility</span>
                <span>{isPublished ? 'Published (timing enforced)' : 'Draft (organizer only)'}</span>
                <span style={{ color: 'var(--text-muted)' }}>Scoring Model</span>
                <span style={{ textTransform: 'capitalize' }}>{scoringMode}</span>
                <span style={{ color: 'var(--text-muted)' }}>Deck Motif</span>
                <span style={{ textTransform: 'capitalize' }}>
                  {bannerMotif} • Max {maxTeamSize} operatives/crew
                </span>
              </div>
            </div>
          )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '1.35rem' }}>
            <button
              type="button"
              className="btn-console"
              disabled={step === 1}
              onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
            >
              Back
            </button>
            <div style={{ display: 'flex', gap: '0.6rem' }}>
              {step < 4 ? (
                <button
                  type="button"
                  className="btn-console btn-primary"
                  onClick={() => goToStep((step + 1) as 1 | 2 | 3 | 4)}
                >
                  Next Step
                </button>
              ) : (
                <button type="submit" className="btn-console btn-success" disabled={submitting}>
                  {submitting ? 'Deploying...' : isEditing ? 'Save Mission Changes' : 'Create Mission'}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
