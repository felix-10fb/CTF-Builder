import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Flag,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { ApiError, apiRequest, apiUrl, downloadAttachment } from '../lib/api';
import { useAudio } from '../lib/audio';
import type { ChallengeItem, FlagSubmitResponse, TeamDetails } from '../lib/types';
import { SECTOR_META } from './ShipMapNav';

interface Props {
  eventId: string;
  eventEnded: boolean;
  challenge: ChallengeItem;
  team: TeamDetails | null;
  onClose: () => void;
  onTeamJoined: (team: TeamDetails) => void;
  onSolved: (challengeId: string, response: FlagSubmitResponse) => void;
}

export function ChallengeModal({
  eventId,
  eventEnded,
  challenge,
  team,
  onClose,
  onTeamJoined,
  onSolved,
}: Props) {
  const { playSfx } = useAudio();
  const [flagInput, setFlagInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'correct' | 'incorrect' | 'already_solved' | 'rate_limited' | 'error';
    text: string;
  } | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    playSfx('open');
  }, [playSfx]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = setInterval(() => {
      setCooldownSec((s) => (s > 1 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownSec]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const sector = SECTOR_META[challenge.category];

  const handleSoloLaunch = async () => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ team: TeamDetails }>(`/api/events/${eventId}/teams/solo`, {
        method: 'POST',
      });
      onTeamJoined(res.team);
    } catch (err) {
      setFeedback({ kind: 'error', text: (err as Error).message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitFlag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flagInput.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<FlagSubmitResponse>(
        `/api/events/${eventId}/challenges/${challenge.id}/submit`,
        {
          method: 'POST',
          body: JSON.stringify({ flag: flagInput.trim() }),
        },
      );

      if (res.status === 'correct') {
        playSfx('success');
        setFeedback({
          kind: 'correct',
          text: res.message ?? `Flag captured! +${res.pointsAwarded ?? challenge.currentPoints} pts`,
        });
        setFlagInput('');
        onSolved(challenge.id, res);
      } else if (res.status === 'already_solved') {
        playSfx('open');
        setFeedback({
          kind: 'already_solved',
          text: res.message ?? 'Your crew has already solved this challenge.',
        });
        onSolved(challenge.id, res);
      } else if (res.status === 'incorrect') {
        playSfx('error');
        const rem =
          typeof res.remainingAttempts === 'number'
            ? ` (${res.remainingAttempts} attempt${res.remainingAttempts === 1 ? '' : 's'} left before cooldown)`
            : '';
        setFeedback({
          kind: 'incorrect',
          text: `${res.message ?? 'Incorrect flag.'}${rem}`,
        });
      }
    } catch (err) {
      playSfx('error');
      const apiErr = err as ApiError;
      if (apiErr.status === 429 || apiErr.code === 'RATE_LIMITED') {
        const wait = apiErr.retryAfterSeconds ?? 60;
        setCooldownSec(wait);
        setFeedback({
          kind: 'rate_limited',
          text: apiErr.message || `Rate limited. Try again in ${wait}s.`,
        });
      } else {
        setFeedback({ kind: 'error', text: apiErr.message });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownload = async (attId: string, filename: string) => {
    setDownloadingId(attId);
    try {
      await downloadAttachment(eventId, attId, filename);
    } catch (err) {
      setFeedback({ kind: 'error', text: (err as Error).message });
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-chal-title"
      className="modal-backdrop-enter"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: 'rgba(4, 7, 13, 0.82)',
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
          borderTop: `5px solid ${challenge.solvedByTeam ? 'var(--reactor-green)' : sector.color}`,
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
          <div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
              <span className="font-mono" style={{ fontSize: '0.76rem', fontWeight: 700, color: sector.color }}>
                {sector.sector.toUpperCase()} • {challenge.category.toUpperCase()}
              </span>
              <span
                className="font-mono"
                style={{
                  fontSize: '0.76rem',
                  color: 'var(--text-secondary)',
                  background: 'var(--hull-surface)',
                  padding: '0.15rem 0.5rem',
                  borderRadius: 8,
                }}
              >
                {challenge.difficulty} • {challenge.currentPoints} pts ({challenge.solveCount} solves)
              </span>
            </div>
            <h2 id="modal-chal-title" style={{ margin: '0.35rem 0 0', fontSize: '1.4rem' }}>
              {challenge.title}
            </h2>
          </div>

          <button type="button" className="btn-console" aria-label="Close task dialog" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* Team Solved Banner */}
        {challenge.solvedByTeam && (
          <div
            style={{
              marginTop: '0.9rem',
              padding: '0.7rem 0.95rem',
              borderRadius: 12,
              background: 'rgba(42, 211, 122, 0.14)',
              border: '1.5px solid var(--reactor-green)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.55rem',
              fontSize: '0.88rem',
              fontWeight: 600,
              color: '#ccffe2',
            }}
          >
            <CheckCircle2 size={18} color="var(--reactor-green)" />
            <span>
              Cleared by crewmate <strong>{challenge.solveInfo?.solvedByUsername ?? 'Teammate'}</strong>
              {challenge.solveInfo?.solvedAt
                ? ` at ${new Date(challenge.solveInfo.solvedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : ''}
              . Points already credited to your crew.
            </span>
          </div>
        )}

        {/* Markdown Briefing */}
        <div
          className="markdown-body"
          style={{
            marginTop: '1rem',
            padding: '0.95rem 1.05rem',
            background: 'var(--hull-surface)',
            border: '1.5px solid var(--console-border)',
            borderRadius: 14,
          }}
        >
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{challenge.description}</ReactMarkdown>
        </div>

        {/* Interactive Sandbox quick-open hint if challenge references /sandbox/ */}
        {challenge.description.includes('/sandbox/') && (
          <div
            style={{
              marginTop: '0.8rem',
              padding: '0.65rem 0.9rem',
              background: 'rgba(92, 225, 230, 0.1)',
              border: '1.5px solid rgba(92, 225, 230, 0.45)',
              borderRadius: 12,
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.6rem',
              fontSize: '0.84rem',
            }}
          >
            <span>Live sandbox target available for this Web sector challenge:</span>
            <a
              href={apiUrl(
                challenge.description.match(/\/sandbox\/[a-z0-9/_-]+/i)?.[0] ?? '/sandbox/airlock-beacon',
              )}
              target="_blank"
              rel="noreferrer"
              className="btn-console btn-primary"
              style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
            >
              Open Sandbox Target
            </a>
          </div>
        )}

        {/* Attachments */}
        {challenge.attachments.length > 0 && (
          <div style={{ marginTop: '1rem' }}>
            <div className="console-label">Task Artifacts ({challenge.attachments.length})</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem' }}>
              {challenge.attachments.map((att) => (
                <button
                  key={att.id}
                  type="button"
                  className="btn-console"
                  disabled={downloadingId === att.id}
                  onClick={() => handleDownload(att.id, att.filename)}
                  style={{ fontSize: '0.84rem', padding: '0.48rem 0.85rem' }}
                >
                  <Download size={15} color="var(--visor-cyan)" />
                  <span className="font-mono">{att.filename}</span>
                  <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                    ({(att.sizeBytes / 1024).toFixed(1)} KB)
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Submission Console */}
        <div
          className="console-panel-raised"
          style={{ marginTop: '1.15rem', padding: '1rem 1.05rem' }}
        >
          <div className="console-label" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Flag size={14} color="var(--visor-cyan)" />
            <span>Flag Transmission Terminal</span>
          </div>

          {!team ? (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
                paddingTop: '0.3rem',
              }}
            >
              <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Users size={16} color="var(--caution-amber)" />
                <span>Join a crew on the Crew Bay page or launch solo to submit flags.</span>
              </div>
              <button
                type="button"
                className="btn-console btn-amber"
                disabled={submitting || eventEnded}
                onClick={handleSoloLaunch}
              >
                Launch Solo Crew
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmitFlag} style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
              <input
                aria-label="Submit flag"
                className="console-input font-mono"
                style={{ flex: '1 1 260px' }}
                value={flagInput}
                onChange={(e) => setFlagInput(e.target.value)}
                placeholder="CTF{...}"
                disabled={submitting || eventEnded || challenge.solvedByTeam || cooldownSec > 0}
              />
              <button
                type="submit"
                className="btn-console btn-success"
                disabled={
                  submitting ||
                  eventEnded ||
                  challenge.solvedByTeam ||
                  cooldownSec > 0 ||
                  !flagInput.trim()
                }
              >
                {cooldownSec > 0
                  ? `Cooldown (${cooldownSec}s)`
                  : submitting
                    ? 'Verifying...'
                    : challenge.solvedByTeam
                      ? 'Already Cleared'
                      : 'Submit Flag'}
              </button>
            </form>
          )}

          {eventEnded && (
            <div style={{ marginTop: '0.6rem', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              This mission has ended. Submissions are locked.
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={
                feedback.kind === 'correct'
                  ? 'feedback-celebrate'
                  : feedback.kind === 'incorrect' || feedback.kind === 'error'
                    ? 'feedback-shake'
                    : ''
              }
              style={{
                marginTop: '0.75rem',
                padding: '0.65rem 0.85rem',
                borderRadius: 12,
                display: 'flex',
                alignItems: 'center',
                gap: '0.55rem',
                fontSize: '0.88rem',
                fontWeight: 600,
                background:
                  feedback.kind === 'correct' || feedback.kind === 'already_solved'
                    ? 'rgba(42, 211, 122, 0.14)'
                    : feedback.kind === 'rate_limited'
                      ? 'rgba(255, 176, 32, 0.16)'
                      : 'rgba(255, 77, 90, 0.15)',
                border: `1.5px solid ${
                  feedback.kind === 'correct' || feedback.kind === 'already_solved'
                    ? 'var(--reactor-green)'
                    : feedback.kind === 'rate_limited'
                      ? 'var(--caution-amber)'
                      : 'var(--emergency-red)'
                }`,
              }}
            >
              {feedback.kind === 'correct' || feedback.kind === 'already_solved' ? (
                <CheckCircle2 size={17} color="var(--reactor-green)" />
              ) : feedback.kind === 'rate_limited' ? (
                <Clock size={17} color="var(--caution-amber)" />
              ) : feedback.kind === 'incorrect' ? (
                <ShieldAlert size={17} color="var(--emergency-red)" />
              ) : (
                <AlertCircle size={17} color="var(--emergency-red)" />
              )}
              <span>
                {feedback.text}
                {cooldownSec > 0 && feedback.kind === 'rate_limited' ? ` (${cooldownSec}s remaining)` : ''}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
