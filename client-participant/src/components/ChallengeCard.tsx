import { CheckCircle2, Paperclip } from 'lucide-react';
import type { ChallengeItem } from '../lib/types';
import { SECTOR_META } from './ShipMapNav';

interface Props {
  challenge: ChallengeItem;
  onOpen: (ch: ChallengeItem) => void;
}

export function ChallengeCard({ challenge, onOpen }: Props) {
  const meta = SECTOR_META[challenge.category] ?? {
    sector: 'Deck',
    color: '#5CE1E6',
    short: 'TASK',
  };

  return (
    <button
      type="button"
      onClick={() => onOpen(challenge)}
      className="console-panel"
      style={{
        width: '100%',
        textAlign: 'left',
        padding: '1.05rem 1.15rem',
        cursor: 'pointer',
        borderLeft: `6px solid ${challenge.solvedByTeam ? 'var(--reactor-green)' : meta.color}`,
        background: challenge.solvedByTeam
          ? 'linear-gradient(180deg, rgba(42, 211, 122, 0.11), var(--console-panel))'
          : 'var(--console-panel)',
        color: 'var(--text-primary)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: '0.8rem',
        transition: 'transform 130ms ease, border-color 130ms ease',
      }}
    >
      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.5rem',
            marginBottom: '0.45rem',
          }}
        >
          <span
            className="font-mono"
            style={{
              fontSize: '0.73rem',
              fontWeight: 700,
              color: challenge.solvedByTeam ? 'var(--reactor-green)' : meta.color,
              textTransform: 'uppercase',
            }}
          >
            {meta.sector} • {challenge.category}
          </span>
          <span
            className="font-mono"
            style={{
              fontWeight: 700,
              fontSize: '0.96rem',
              color: challenge.solvedByTeam ? 'var(--reactor-green)' : 'var(--visor-cyan)',
            }}
          >
            {challenge.currentPoints} pts
          </span>
        </div>

        <h3 style={{ margin: '0 0 0.35rem', fontSize: '1.12rem', lineHeight: 1.25 }}>
          {challenge.title}
        </h3>
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.5rem',
          fontSize: '0.78rem',
          color: 'var(--text-muted)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <span
            style={{
              background: 'var(--hull-surface)',
              padding: '0.18rem 0.5rem',
              borderRadius: 8,
              color: 'var(--text-secondary)',
            }}
          >
            {challenge.difficulty}
          </span>
          <span>{challenge.solveCount} solve{challenge.solveCount === 1 ? '' : 's'}</span>
          {challenge.attachments.length > 0 && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
              <Paperclip size={13} />
              {challenge.attachments.length}
            </span>
          )}
        </div>

        {challenge.solvedByTeam && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              color: 'var(--reactor-green)',
              fontWeight: 700,
            }}
          >
            <CheckCircle2 size={15} />
            {challenge.solveInfo?.solvedByUsername
              ? `Cleared (${challenge.solveInfo.solvedByUsername})`
              : 'Cleared'}
          </span>
        )}
      </div>
    </button>
  );
}
