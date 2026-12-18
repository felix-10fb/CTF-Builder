import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Dices, FileUp, KeyRound, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAudio } from '../lib/audio';
import type {
  AdminChallengeItem,
  AttachmentItem,
  ChallengeCategory,
  ChallengeDifficulty,
} from '../lib/types';

interface Props {
  eventId: string;
  initialChallenge?: AdminChallengeItem | null;
  onClose: () => void;
  onSaved: () => void;
}

const CATEGORIES: Array<{ value: ChallengeCategory; sector: string }> = [
  { value: 'Web', sector: 'Comms Bay' },
  { value: 'Crypto', sector: 'Navigation Core' },
  { value: 'Pwn', sector: 'Reactor Core' },
  { value: 'Forensics', sector: 'MedBay Scanner' },
  { value: 'Misc', sector: 'Cargo Hold' },
];

export function ChallengeEditor({ eventId, initialChallenge, onClose, onSaved }: Props) {
  const { playSfx } = useAudio();
  const isEditing = Boolean(initialChallenge);
  const [title, setTitle] = useState(initialChallenge?.title ?? '');
  const [category, setCategory] = useState<ChallengeCategory>(initialChallenge?.category ?? 'Web');
  const [difficulty, setDifficulty] = useState<ChallengeDifficulty>(
    initialChallenge?.difficulty ?? 'Medium',
  );
  const [basePoints, setBasePoints] = useState(initialChallenge?.basePoints ?? 300);
  const [minPoints, setMinPoints] = useState(initialChallenge?.minPoints ?? 100);
  const [decay, setDecay] = useState(initialChallenge?.decay ?? 10);
  const [flagMode, setFlagMode] = useState<'static' | 'dynamic'>(
    initialChallenge?.flagMode ?? 'static',
  );
  const [flagValue, setFlagValue] = useState('');
  const [dynamicPrefix, setDynamicPrefix] = useState(initialChallenge?.dynamicPrefix ?? 'CTF{');
  const [isActive, setIsActive] = useState(initialChallenge?.isActive ?? true);
  const [description, setDescription] = useState(
    initialChallenge?.description ??
      '### Sector Briefing\n\nDescribe the vulnerability, artifact, or service clue here.\n\n- Flag format: `CTF{...}`',
  );
  const [attachments, setAttachments] = useState<AttachmentItem[]>(
    initialChallenge?.attachments ?? [],
  );

  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');

  useEffect(() => {
    playSfx('open');
  }, [playSfx]);

  const handleGenerateFlag = async () => {
    setError(null);
    try {
      const res = await apiRequest<{ flag: string }>('/api/admin/challenges/generate-flag', {
        method: 'POST',
        body: JSON.stringify({ prefix: dynamicPrefix || 'CTF{', label: title || category }),
      });
      setFlagValue(res.flag);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isEditing && flagMode === 'static' && !flagValue.trim()) {
      setError('Enter or generate a static flag before creating the challenge.');
      return;
    }

    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        title: title.trim(),
        category,
        difficulty,
        basePoints: Number(basePoints),
        minPoints: Number(minPoints),
        decay: Number(decay),
        flagMode,
        dynamicPrefix: dynamicPrefix.trim() || 'CTF{',
        isActive,
        description,
      };
      if (flagValue.trim()) {
        body.flag = flagValue.trim();
      }

      if (isEditing) {
        await apiRequest(`/api/admin/challenges/${initialChallenge!.id}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
      } else {
        await apiRequest(`/api/admin/events/${eventId}/challenges`, {
          method: 'POST',
          body: JSON.stringify(body),
        });
      }

      playSfx('success');
      onSaved();
    } catch (err) {
      playSfx('error');
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !initialChallenge) return;
    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiRequest<{ attachment: AttachmentItem }>(
        `/api/admin/challenges/${initialChallenge.id}/attachments`,
        {
          method: 'POST',
          body: formData,
        },
      );
      setAttachments((prev) => [...prev, res.attachment]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDeleteAttachment = async (attId: string) => {
    try {
      await apiRequest(`/api/admin/attachments/${attId}`, { method: 'DELETE' });
      setAttachments((prev) => prev.filter((a) => a.id !== attId));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="challenge-editor-title"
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
          maxWidth: 880,
          maxHeight: '92vh',
          overflowY: 'auto',
          padding: '1.4rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <div>
            <h2 id="challenge-editor-title" style={{ margin: 0, fontSize: '1.28rem' }}>
              {isEditing ? `Edit Task: ${initialChallenge?.title}` : 'Create Challenge Task'}
            </h2>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              Flags are hashed with salted HMAC-SHA256 before persistence and never exposed to participants.
            </p>
          </div>
          <button type="button" className="btn-console" aria-label="Close editor" onClick={onClose}>
            <X size={18} />
          </button>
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

        <form onSubmit={handleSave} style={{ display: 'grid', gap: '1rem' }}>
          <div className="grid-3-resp">
            <div>
              <label className="console-label" htmlFor="ch-title">
                Challenge Title
              </label>
              <input
                id="ch-title"
                className="console-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. MedBay Blackbox PCAP"
                required
              />
            </div>
            <div>
              <label className="console-label" htmlFor="ch-cat">
                Category / Sector
              </label>
              <select
                id="ch-cat"
                className="console-select"
                value={category}
                onChange={(e) => setCategory(e.target.value as ChallengeCategory)}
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.value} ({c.sector})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="console-label" htmlFor="ch-diff">
                Difficulty
              </label>
              <select
                id="ch-diff"
                className="console-select"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as ChallengeDifficulty)}
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
            </div>
          </div>

          {/* Points & Decay */}
          <div className="grid-4-resp">
            <div>
              <label className="console-label" htmlFor="ch-base">
                Base Points
              </label>
              <input
                id="ch-base"
                type="number"
                min={10}
                max={10000}
                className="console-input font-mono"
                value={basePoints}
                onChange={(e) => setBasePoints(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="console-label" htmlFor="ch-min">
                Min Points
              </label>
              <input
                id="ch-min"
                type="number"
                min={10}
                max={10000}
                className="console-input font-mono"
                value={minPoints}
                onChange={(e) => setMinPoints(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="console-label" htmlFor="ch-decay">
                Decay Solves
              </label>
              <input
                id="ch-decay"
                type="number"
                min={1}
                max={500}
                className="console-input font-mono"
                value={decay}
                onChange={(e) => setDecay(Number(e.target.value))}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end' }}>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.55rem',
                  width: '100%',
                  padding: '0.62rem 0.8rem',
                  background: 'var(--hull-surface)',
                  border: '2px solid var(--console-border)',
                  borderRadius: 12,
                  cursor: 'pointer',
                  fontSize: '0.88rem',
                  fontWeight: 600,
                }}
              >
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                Visible to Crews
              </label>
            </div>
          </div>

          {/* Flag Config */}
          <div className="console-panel-raised" style={{ padding: '0.9rem 1rem' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', marginBottom: '0.7rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.92rem' }}>
                <KeyRound size={16} color="var(--visor-cyan)" />
                <span>Flag Validation Mode</span>
              </div>
              <div style={{ display: 'flex', gap: '0.45rem' }}>
                <button
                  type="button"
                  className={`btn-console ${flagMode === 'static' ? 'btn-primary' : ''}`}
                  style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
                  onClick={() => setFlagMode('static')}
                >
                  Static Hashed
                </button>
                <button
                  type="button"
                  className={`btn-console ${flagMode === 'dynamic' ? 'btn-primary' : ''}`}
                  style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
                  onClick={() => setFlagMode('dynamic')}
                >
                  Per-Team Dynamic
                </button>
              </div>
            </div>

            {flagMode === 'static' ? (
              <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
                <input
                  className="console-input font-mono"
                  value={flagValue}
                  onChange={(e) => setFlagValue(e.target.value)}
                  placeholder={
                    isEditing
                      ? 'Hashed flag already stored — leave blank to keep existing, or enter new flag'
                      : 'CTF{your_secret_flag}'
                  }
                />
                <button
                  type="button"
                  className="btn-console btn-amber"
                  style={{ whiteSpace: 'nowrap' }}
                  onClick={handleGenerateFlag}
                >
                  <Dices size={16} />
                  Generate Flag
                </button>
              </div>
            ) : (
              <div style={{ display: 'grid', gap: '0.45rem' }}>
                <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
                  <input
                    className="console-input font-mono"
                    value={dynamicPrefix}
                    onChange={(e) => setDynamicPrefix(e.target.value)}
                    placeholder="CTF{sector_"
                    style={{ maxWidth: 260 }}
                  />
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    Server derives unique HMAC-SHA256 flags per team (`{dynamicPrefix || 'CTF{'}&lt;team_hmac_16&gt;&#125;`).
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Markdown Editor & Live Preview */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
              <span className="console-label" style={{ marginBottom: 0 }}>
                Markdown Briefing
              </span>
              <div style={{ display: 'flex', gap: '0.35rem' }}>
                <button
                  type="button"
                  className={`btn-console ${tab === 'edit' ? 'btn-primary' : ''}`}
                  style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                  onClick={() => setTab('edit')}
                >
                  Write Markdown
                </button>
                <button
                  type="button"
                  className={`btn-console ${tab === 'preview' ? 'btn-primary' : ''}`}
                  style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                  onClick={() => setTab('preview')}
                >
                  Live Preview
                </button>
              </div>
            </div>

            {tab === 'edit' ? (
              <textarea
                className="console-textarea font-mono"
                rows={8}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            ) : (
              <div
                className="markdown-body"
                style={{
                  minHeight: 190,
                  background: 'var(--hull-surface)',
                  border: '2px solid var(--console-border)',
                  borderRadius: 12,
                  padding: '0.85rem 1rem',
                }}
              >
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{description}</ReactMarkdown>
              </div>
            )}
          </div>

          {/* Attachments Section */}
          <div className="console-panel-raised" style={{ padding: '0.9rem 1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>Challenge Attachments (PCAPs, Binaries, Data)</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {isEditing
                    ? 'Max 10 MB per file. Saved with UUID storage names and downloaded as safe attachments.'
                    : 'Save the challenge first, then upload PCAP/binary attachments right here.'}
                </div>
              </div>
              {isEditing && (
                <label className="btn-console btn-primary" style={{ cursor: 'pointer', fontSize: '0.82rem' }}>
                  <FileUp size={15} />
                  <span>{uploading ? 'Uploading...' : 'Upload File'}</span>
                  <input
                    type="file"
                    hidden
                    onChange={handleUploadAttachment}
                    disabled={uploading}
                  />
                </label>
              )}
            </div>

            {attachments.length > 0 && (
              <div style={{ display: 'grid', gap: '0.45rem', marginTop: '0.75rem' }}>
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      background: 'var(--hull-surface)',
                      border: '1.5px solid var(--console-border)',
                      borderRadius: 10,
                      padding: '0.45rem 0.7rem',
                      fontSize: '0.84rem',
                    }}
                  >
                    <div>
                      <span className="font-mono" style={{ color: 'var(--visor-cyan)', fontWeight: 600 }}>
                        {att.filename}
                      </span>{' '}
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}>
                        ({(att.sizeBytes / 1024).toFixed(1)} KB • sha256: {att.sha256.slice(0, 12)}…)
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn-console btn-danger"
                      style={{ padding: '0.28rem 0.55rem', fontSize: '0.75rem' }}
                      onClick={() => handleDeleteAttachment(att.id)}
                      aria-label={`Delete ${att.filename}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.7rem' }}>
            <button type="button" className="btn-console" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-console btn-success" disabled={saving}>
              {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Challenge'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
