import type { ChallengeCategory, ChallengeItem } from '../lib/types';

export const SECTOR_META: Record<
  ChallengeCategory,
  { sector: string; color: string; short: string }
> = {
  Web: { sector: 'Comms Bay', color: '#5CE1E6', short: 'COMMS' },
  Crypto: { sector: 'Nav Core', color: '#A78BFA', short: 'NAV' },
  Pwn: { sector: 'Reactor', color: '#FF4D5A', short: 'REACTOR' },
  Forensics: { sector: 'MedBay', color: '#2AD37A', short: 'MEDBAY' },
  Misc: { sector: 'Cargo Hold', color: '#FFB020', short: 'CARGO' },
};

interface Props {
  challenges: ChallengeItem[];
  selectedCategory: string;
  onSelectCategory: (cat: string) => void;
}

export function ShipMapNav({ challenges, selectedCategory, onSelectCategory }: Props) {
  const categories: Array<'ALL' | ChallengeCategory> = [
    'ALL',
    'Web',
    'Crypto',
    'Forensics',
    'Pwn',
    'Misc',
  ];

  const countFor = (cat: 'ALL' | ChallengeCategory) => {
    const subset = cat === 'ALL' ? challenges : challenges.filter((c) => c.category === cat);
    const solved = subset.filter((c) => c.solvedByTeam).length;
    return { total: subset.length, solved };
  };

  return (
    <section
      className="console-panel"
      style={{ padding: '0.9rem 1.05rem' }}
      aria-label="Ship sector task navigation"
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          marginBottom: '0.7rem',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          {/* Original geometric tactical ship schematic icon */}
          <svg width="26" height="18" viewBox="0 0 26 18" aria-hidden="true">
            <path
              d="M2 9 L7 3 L19 3 L24 9 L19 15 L7 15 Z"
              fill="none"
              stroke="#5CE1E6"
              strokeWidth="2"
            />
            <circle cx="13" cy="9" r="2.6" fill="#2AD37A" />
          </svg>
          <span className="font-display" style={{ fontWeight: 700, fontSize: '0.98rem' }}>
            SHIP DECK SECTORS
          </span>
        </div>
        <span className="font-mono" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
          {countFor('ALL').solved}/{countFor('ALL').total} TASKS COMPLETED
        </span>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))',
          gap: '0.55rem',
        }}
      >
        {categories.map((cat) => {
          const stats = countFor(cat);
          const isAll = cat === 'ALL';
          const meta = isAll ? null : SECTOR_META[cat];
          const accent = meta?.color ?? '#5CE1E6';
          const active = selectedCategory === cat;
          const allCleared = stats.total > 0 && stats.solved === stats.total;

          return (
            <button
              key={cat}
              type="button"
              onClick={() => onSelectCategory(cat)}
              className="console-panel-raised console-card-interactive"
              style={{
                padding: '0.6rem 0.75rem',
                textAlign: 'left',
                cursor: 'pointer',
                borderColor: active ? accent : 'var(--console-border)',
                background: active ? 'rgba(92, 225, 230, 0.14)' : 'var(--hull-surface)',
                color: 'var(--text-primary)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.25rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span
                  className="font-mono"
                  style={{ fontSize: '0.72rem', fontWeight: 700, color: accent }}
                >
                  {isAll ? 'ALL DECKS' : meta!.short}
                </span>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: allCleared
                      ? 'var(--reactor-green)'
                      : stats.total > 0
                        ? accent
                        : 'var(--text-muted)',
                  }}
                />
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                {isAll ? 'All Tasks' : cat}
              </div>
              <div className="font-mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                {stats.solved}/{stats.total} cleared
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
