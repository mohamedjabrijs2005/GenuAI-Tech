'use client';

import { useState } from 'react';
import { ShieldAlert, CheckCircle2, Info, Search, Loader2 } from 'lucide-react';
import api from '@/lib/api';

interface Signal {
  code: string;
  severity: 'positive' | 'review' | 'info' | string;
  message: string;
}

interface SignalResult {
  safeToInspect: boolean;
  isHttps?: boolean;
  hostname?: string;
  githubMetadata?: {
    fullName: string;
    isFork: boolean;
    language: string | null;
    stars: number;
    pushedAt: string | null;
  } | null;
  signals: Signal[];
  note?: string;
}

export default function EvidenceSignalBadge({ evidenceId }: { evidenceId: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [probeGitHub, setProbeGitHub] = useState(false);
  const [result, setResult] = useState<SignalResult | null>(null);
  const [error, setError] = useState('');

  async function inspect(withProbe: boolean) {
    setLoading(true);
    setError('');
    setOpen(true);
    try {
      const res = await api.get(`/company/skill-claims/evidence/${evidenceId}/signals`, {
        params: withProbe ? { probe: 'true' } : undefined,
      });
      setResult(res.data);
    } catch (err: any) {
      setResult(null);
      setError(err?.response?.data?.error || 'Could not inspect link signals.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => (open && !loading ? setOpen(false) : inspect(probeGitHub))}
          disabled={loading}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '4px 10px',
            borderRadius: 6,
            fontSize: 11.5,
            fontWeight: 700,
            border: '1px solid #fde68a',
            background: '#fffbeb',
            color: '#854d0e',
            cursor: loading ? 'not-allowed' : 'pointer',
          }}
        >
          {loading ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
          {open ? 'Hide link signals' : 'Inspect link signals'}
        </button>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: '#78716c', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={probeGitHub}
            onChange={(e) => setProbeGitHub(e.target.checked)}
            style={{ accentColor: '#b8860b' }}
          />
          Check GitHub metadata
        </label>
      </div>

      {open && (
        <div
          style={{
            marginTop: 8,
            padding: '10px 12px',
            borderRadius: 8,
            border: '1px solid #e9e0c9',
            background: '#ffffff',
            fontSize: 12,
          }}
        >
          {loading && (
            <div style={{ color: '#78716c', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Loader2 size={13} className="animate-spin" /> Running SSRF-safe signal checks…
            </div>
          )}

          {!loading && error && (
            <div style={{ color: '#991b1b', fontWeight: 600 }}>{error}</div>
          )}

          {!loading && result && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {result.githubMetadata && (
                <div
                  style={{
                    padding: '6px 10px',
                    borderRadius: 6,
                    background: '#fffdf5',
                    border: '1px solid #fde68a',
                    color: '#44403c',
                    fontSize: 11.5,
                  }}
                >
                  <strong>{result.githubMetadata.fullName}</strong>
                  {' · '}
                  {result.githubMetadata.isFork ? 'Forked repo' : 'Original repo'}
                  {result.githubMetadata.language ? ` · ${result.githubMetadata.language}` : ''}
                  {` · ${result.githubMetadata.stars} stars`}
                </div>
              )}

              {(result.signals || []).map((sig, idx) => {
                const isReview = sig.severity === 'review';
                const isPos = sig.severity === 'positive';
                return (
                  <div
                    key={`${sig.code}-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 7,
                      padding: '6px 8px',
                      borderRadius: 6,
                      background: isPos ? '#fffbeb' : isReview ? '#fef3c7' : '#fffdf7',
                      border: `1px solid ${isReview ? '#d4af37' : '#e9e0c9'}`,
                      color: '#44403c',
                    }}
                  >
                    {isPos ? (
                      <CheckCircle2 size={13} style={{ color: '#a16207', flexShrink: 0, marginTop: 2 }} />
                    ) : isReview ? (
                      <ShieldAlert size={13} style={{ color: '#854d0e', flexShrink: 0, marginTop: 2 }} />
                    ) : (
                      <Info size={13} style={{ color: '#78716c', flexShrink: 0, marginTop: 2 }} />
                    )}
                    <span>{sig.message}</span>
                  </div>
                );
              })}

              {result.note && (
                <div style={{ fontSize: 11, color: '#78716c' }}>{result.note}</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
