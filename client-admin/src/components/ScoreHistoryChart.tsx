import React, { useMemo, useState } from 'react';
import { getSuitHex } from './CrewAvatar';
import type { TeamHistorySeries } from '../lib/types';

interface Props {
  series: TeamHistorySeries[];
  title?: string;
}

export function ScoreHistoryChart({ series, title = 'Telemetry Progression' }: Props) {
  const [mode, setMode] = useState<'score' | 'rank'>('score');
  const [hovered, setHovered] = useState<{
    teamName: string;
    challengeTitle: string;
    value: string;
    time: string;
    color: string;
  } | null>(null);

  const chartData = useMemo(() => {
    const allPoints = series.flatMap((s) => s.points);
    if (allPoints.length === 0) return null;

    const times = allPoints.map((p) => new Date(p.timestamp).getTime());
    const minT = Math.min(...times);
    const maxT = Math.max(...times, minT + 60_000);
    const maxScore = Math.max(100, ...allPoints.map((p) => p.score));
    const maxRank = Math.max(2, series.length, ...allPoints.map((p) => p.rank));

    return { minT, maxT, maxScore, maxRank };
  }, [series]);

  const W = 720;
  const H = 250;
  const PAD_L = 52;
  const PAD_R = 20;
  const PAD_T = 20;
  const PAD_B = 34;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  if (!chartData || series.length === 0) {
    return (
      <div className="console-panel" style={{ padding: '1.2rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
          <h3 style={{ margin: 0, fontSize: '1.05rem' }}>{title}</h3>
        </div>
        <div style={{ padding: '2.2rem 1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
          No flag captures recorded yet. Progression lines appear automatically on the first solve.
        </div>
      </div>
    );
  }

  const xFor = (iso: string) => {
    const t = new Date(iso).getTime();
    return PAD_L + ((t - chartData.minT) / (chartData.maxT - chartData.minT)) * plotW;
  };

  const yFor = (score: number, rank: number) => {
    if (mode === 'score') {
      return PAD_T + plotH - (score / chartData.maxScore) * plotH;
    }
    // Rank 1 at top, maxRank at bottom
    const clamped = Math.max(1, Math.min(chartData.maxRank, rank));
    return PAD_T + ((clamped - 1) / Math.max(1, chartData.maxRank - 1)) * plotH;
  };

  const yTicks =
    mode === 'score'
      ? [0, 0.25, 0.5, 0.75, 1].map((r) => ({
          val: Math.round(chartData.maxScore * r),
          y: PAD_T + plotH - r * plotH,
        }))
      : Array.from({ length: chartData.maxRank }, (_, i) => i + 1).map((rk) => ({
          val: `#${rk}`,
          y: yFor(0, rk),
        }));

  return (
    <div className="console-panel" style={{ padding: '1.1rem 1.2rem' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          marginBottom: '0.75rem',
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: '1.05rem' }}>{title}</h3>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            {hovered
              ? `${hovered.teamName} • ${hovered.challengeTitle} (${hovered.value} at ${hovered.time})`
              : 'Top crews chronological trajectory — hover nodes for solve details'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.4rem' }} role="group" aria-label="Chart metric mode">
          <button
            type="button"
            className={`btn-console ${mode === 'score' ? 'btn-primary' : ''}`}
            style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
            onClick={() => setMode('score')}
          >
            Score
          </button>
          <button
            type="button"
            className={`btn-console ${mode === 'rank' ? 'btn-primary' : ''}`}
            style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
            onClick={() => setMode('rank')}
          >
            Rank
          </button>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
        role="img"
        aria-label="Crew score and rank progression chart"
      >
        {/* Grid lines */}
        {yTicks.map((tick, idx) => (
          <g key={idx}>
            <line
              x1={PAD_L}
              y1={tick.y}
              x2={W - PAD_R}
              y2={tick.y}
              stroke="#263653"
              strokeDasharray="4 4"
            />
            <text
              x={PAD_L - 8}
              y={tick.y + 4}
              textAnchor="end"
              fill="#7d90b5"
              fontSize="11"
              fontFamily="JetBrains Mono, monospace"
            >
              {tick.val}
            </text>
          </g>
        ))}

        {/* Team paths */}
        {series.map((team) => {
          const strokeColor = getSuitHex(team.suitColor);
          const pts = team.points;
          if (pts.length === 0) return null;

          // Extend latest point horizontally to current rightmost time so leader lines stay readable
          const coords = pts.map((p) => ({
            x: xFor(p.timestamp),
            y: yFor(p.score, p.rank),
            raw: p,
          }));
          const d = coords
            .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
            .join(' ');

          return (
            <g key={team.teamId}>
              <path
                d={d}
                fill="none"
                stroke={strokeColor}
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ transition: 'all 260ms ease' }}
              />
              {coords.map((c, idx) => (
                <circle
                  key={`${team.teamId}-${idx}`}
                  cx={c.x}
                  cy={c.y}
                  r={idx === coords.length - 1 ? 5.2 : 4}
                  fill={strokeColor}
                  stroke="#080d17"
                  strokeWidth="2"
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() =>
                    setHovered({
                      teamName: team.teamName,
                      challengeTitle: c.raw.challengeTitle,
                      value: mode === 'score' ? `${c.raw.score} pts` : `Rank #${c.raw.rank}`,
                      time: new Date(c.raw.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      }),
                      color: strokeColor,
                    })
                  }
                  onMouseLeave={() => setHovered(null)}
                />
              ))}
            </g>
          );
        })}

        {/* Time axis labels */}
        <text
          x={PAD_L}
          y={H - 8}
          fill="#7d90b5"
          fontSize="11"
          fontFamily="JetBrains Mono, monospace"
        >
          {new Date(chartData.minT).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </text>
        <text
          x={W - PAD_R}
          y={H - 8}
          textAnchor="end"
          fill="#7d90b5"
          fontSize="11"
          fontFamily="JetBrains Mono, monospace"
        >
          {new Date(chartData.maxT).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </text>
      </svg>

      {/* Legend */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginTop: '0.6rem' }}>
        {series.map((t) => (
          <div key={t.teamId} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem' }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: '50%',
                background: getSuitHex(t.suitColor),
                border: '1.5px solid #060a12',
              }}
            />
            <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{t.teamName}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
