import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useAudio } from '../lib/audio';

export function AudioControl({ compact = false }: { compact?: boolean }) {
  const { status, togglePlayPause, toggleMute } = useAudio();

  const stateLabel =
    status === 'playing' ? 'Playing' : status === 'muted' ? 'Muted' : 'Paused';

  const statusColor =
    status === 'playing'
      ? 'var(--reactor-green)'
      : status === 'muted'
        ? 'var(--emergency-red)'
        : 'var(--text-muted)';

  return (
    <div
      data-audio-control="true"
      className="audio-dock"
      role="group"
      aria-label="Ship ambience audio controls"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.35rem',
        padding: '0.24rem 0.42rem',
        borderRadius: 12,
        background: 'var(--hull-surface)',
        border: '2px solid var(--console-border)',
      }}
    >
      <button
        type="button"
        onClick={togglePlayPause}
        className="btn-console"
        aria-label={status === 'playing' ? 'Pause ship ambience' : 'Play ship ambience'}
        aria-pressed={status === 'playing'}
        title={status === 'playing' ? 'Pause ambience' : 'Play ship ambience'}
        style={{
          padding: '0.28rem 0.55rem',
          fontSize: '0.76rem',
          borderRadius: 9,
          borderBottomWidth: 2,
          background: status === 'playing' ? 'rgba(42, 211, 122, 0.16)' : 'var(--console-raised)',
          borderColor: status === 'playing' ? 'var(--reactor-green)' : 'var(--console-border)',
          color: status === 'playing' ? 'var(--reactor-green)' : 'var(--text-primary)',
        }}
      >
        {status === 'playing' ? <Pause size={13} /> : <Play size={13} />}
        {!compact && <span>{status === 'playing' ? 'Playing' : 'Ambience'}</span>}
      </button>

      {/* Equalizer visual indicator */}
      <span
        className={`audio-eq ${status === 'playing' ? 'is-playing' : ''}`}
        aria-hidden="true"
        style={{ color: statusColor }}
      >
        <span />
        <span />
        <span />
      </span>

      <button
        type="button"
        onClick={toggleMute}
        className="btn-console"
        aria-label={status === 'muted' ? 'Unmute ship audio' : 'Mute ship audio'}
        aria-pressed={status === 'muted'}
        title={`Audio state: ${stateLabel}. Click to ${status === 'muted' ? 'unmute' : 'mute'}.`}
        style={{
          padding: '0.28rem 0.45rem',
          fontSize: '0.75rem',
          borderRadius: 9,
          borderBottomWidth: 2,
          borderColor: status === 'muted' ? 'var(--emergency-red)' : 'var(--console-border)',
          color: status === 'muted' ? 'var(--emergency-red)' : 'var(--text-secondary)',
        }}
      >
        {status === 'muted' ? <VolumeX size={14} /> : <Volume2 size={14} />}
      </button>

      <span
        className="font-mono"
        style={{
          fontSize: '0.68rem',
          fontWeight: 700,
          color: statusColor,
          paddingRight: '0.2rem',
          textTransform: 'uppercase',
        }}
      >
        {stateLabel}
      </span>
    </div>
  );
}
