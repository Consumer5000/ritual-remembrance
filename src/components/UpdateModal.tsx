import React from 'react';
import { CheckCircle2, Download, ExternalLink, Loader2, RefreshCw, X } from 'lucide-react';

export interface RitualUpdateCommit {
  sha: string;
  message: string;
  date: string;
}

export interface RitualUpdateStatus {
  installMode: 'git' | 'zip' | 'packaged';
  branch: string;
  currentSha: string;
  latestSha: string;
  behindCount: number;
  updateAvailable: boolean;
  canSyncLatest?: boolean;
  dirty: boolean;
  commits: RitualUpdateCommit[];
  repoUrl: string;
  checkedAt: string;
  error: string | null;
}

interface UpdateModalProps {
  status: RitualUpdateStatus | null;
  checking: boolean;
  updating: boolean;
  progressMessage: string | null;
  errorMessage: string | null;
  onClose: () => void;
  onCheck: () => void;
  onApply: () => void;
  onInstallShortcut: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  status,
  checking,
  updating,
  progressMessage,
  errorMessage,
  onClose,
  onCheck,
  onApply,
  onInstallShortcut,
}) => {
  return (
    <div
      className="inspector-backdrop"
      onClick={() => !updating && onClose()}
      style={{ zIndex: 120 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(520px, 92vw)',
          background: 'rgba(13, 15, 22, 0.96)',
          border: '1px solid var(--border-gold)',
          borderRadius: 16,
          boxShadow: '0 24px 70px rgba(0,0,0,0.65)',
          overflow: 'hidden',
          color: '#f4efe6',
        }}
      >
        <div className="drawer-header" style={{ padding: '16px 20px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16, letterSpacing: '0.04em' }}>
              Updates &amp; Desktop Shortcut
            </h2>
            <span style={{ fontSize: 11, opacity: 0.65 }}>
              GitHub · {status?.branch || 'main'} · {status?.installMode?.toUpperCase() || '—'}
            </span>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            disabled={updating}
            onClick={onClose}
            title="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '10px 14px',
              borderRadius: 10,
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.08)',
              fontSize: 13,
            }}
          >
            <span style={{ opacity: 0.72 }}>Installed version</span>
            <strong style={{ color: 'var(--accent-gold-bright)', fontFamily: 'monospace' }}>
              {status?.currentSha || 'checking…'}
            </strong>
          </div>

          {checking && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, opacity: 0.85 }}>
              <Loader2 size={15} className="spin-icon" />
              <span>Checking GitHub for updates…</span>
            </div>
          )}

          {!checking && status?.error && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: 'rgba(215, 181, 109, 0.1)',
                border: '1px solid rgba(215, 181, 109, 0.35)',
                color: 'var(--accent-gold-bright)',
                fontSize: 12,
                lineHeight: 1.45,
              }}
            >
              {status.error}
            </div>
          )}

          {!checking && status?.dirty && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: 'rgba(215, 181, 109, 0.1)',
                border: '1px solid rgba(215, 181, 109, 0.35)',
                color: 'var(--accent-gold-bright)',
                fontSize: 12,
              }}
            >
              Tracked local files have uncommitted edits. Commit or stash them before updating.
            </div>
          )}

          {!checking && status && !status.error && !status.updateAvailable && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 12px',
                borderRadius: 10,
                background: 'rgba(94, 224, 208, 0.08)',
                border: '1px solid rgba(94, 224, 208, 0.3)',
                color: 'var(--accent-cyan)',
                fontSize: 13,
              }}
            >
              <CheckCircle2 size={16} />
              <span>Up to date with GitHub ({status.latestSha}).</span>
            </div>
          )}

          {!checking && (status?.updateAvailable || (status?.canSyncLatest && status.commits.length > 0)) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 13, color: 'var(--accent-gold-bright)', fontWeight: 600 }}>
                {status.updateAvailable ? (
                  <>
                    {status.behindCount} new commit{status.behindCount === 1 ? '' : 's'} ready →{' '}
                    <span style={{ fontFamily: 'monospace' }}>{status.latestSha}</span>
                  </>
                ) : (
                  <>
                    Latest commits on {status.branch} →{' '}
                    <span style={{ fontFamily: 'monospace' }}>{status.latestSha}</span>
                  </>
                )}
              </div>
              {status.commits.length > 0 && (
                <div
                  style={{
                    maxHeight: 170,
                    overflowY: 'auto',
                    borderRadius: 10,
                    background: 'rgba(0,0,0,0.35)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    padding: '6px 10px',
                  }}
                >
                  {status.commits.map((c) => (
                    <div
                      key={c.sha}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '6px 0',
                        borderBottom: '1px solid rgba(255,255,255,0.06)',
                        fontSize: 12,
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <code style={{ color: 'var(--accent-gold-bright)', marginRight: 8 }}>{c.sha}</code>
                        {c.message}
                      </span>
                      <span style={{ opacity: 0.55, flexShrink: 0, fontSize: 11 }}>{c.date}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {progressMessage && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 12px',
                borderRadius: 10,
                background: 'rgba(215, 181, 109, 0.12)',
                border: '1px solid var(--border-gold)',
                color: 'var(--accent-gold-bright)',
                fontSize: 12,
              }}
            >
              {updating && <Loader2 size={14} className="spin-icon" />}
              <span>{progressMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: 'rgba(235, 87, 87, 0.14)',
                border: '1px solid rgba(235, 87, 87, 0.4)',
                color: '#ffb4b4',
                fontSize: 12,
              }}
            >
              {errorMessage}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              paddingTop: 10,
              borderTop: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                className="btn-subtle-small"
                onClick={onCheck}
                disabled={checking || updating}
              >
                <RefreshCw size={13} />
                <span>Check Again</span>
              </button>
              <button
                type="button"
                className="btn-subtle-small"
                onClick={onInstallShortcut}
                disabled={updating}
              >
                <span>Pin Desktop Icon</span>
              </button>
              {status?.repoUrl && (
                <a
                  href={status.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    color: 'rgba(244,239,230,0.65)',
                    textDecoration: 'none',
                  }}
                >
                  GitHub <ExternalLink size={12} />
                </a>
              )}
            </div>

            {(status?.updateAvailable || status?.canSyncLatest) && (
              <button
                type="button"
                className="btn-primary-gold"
                onClick={onApply}
                disabled={updating || checking || status.dirty}
              >
                {updating ? <Loader2 size={14} className="spin-icon" /> : <Download size={14} />}
                <span>
                  {!status.updateAvailable && status.canSyncLatest
                    ? 'Sync Latest & Relaunch'
                    : 'Update & Relaunch'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
