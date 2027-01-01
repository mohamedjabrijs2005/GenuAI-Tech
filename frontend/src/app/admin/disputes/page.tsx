'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Gavel, RefreshCw, AlertCircle, ExternalLink } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { PermissionDeniedState } from '@/components/admin/States';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import api from '@/lib/api';

interface AppealRow {
  id: string;
  evidenceId: string;
  status: string;
  reason: string;
  supportingUrl: string | null;
  resolutionNote: string | null;
  candidateName: string;
  candidateEmail: string;
  companyName: string;
  evidenceTitle: string;
  evidenceStatus: string;
  createdAt: string | null;
  resolvedAt: string | null;
}

export default function VerificationAppealsPage() {
  const { hasPermission } = useAdminAuth();
  const [appeals, setAppeals] = useState<AppealRow[]>([]);
  const [filter, setFilter] = useState<'ALL' | 'OPEN' | 'RESOLVED'>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/admin/disputes');
      setAppeals(Array.isArray(res.data?.disputes) ? res.data.disputes : []);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Could not load verification appeals.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!hasPermission('resolve_disputes')) {
    return <PermissionDeniedState requiredRole="Support Admin, Trust & Safety Admin or Super Admin" />;
  }

  const openCount = appeals.filter((a) => ['OPEN', 'UNDER_REVIEW'].includes(a.status)).length;
  const resolvedCount = appeals.length - openCount;
  const visible = appeals.filter((a) => {
    if (filter === 'OPEN') return ['OPEN', 'UNDER_REVIEW'].includes(a.status);
    if (filter === 'RESOLVED') return !['OPEN', 'UNDER_REVIEW'].includes(a.status);
    return true;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <PageHeader
        title="Verification Appeals"
        subtitle="Platform oversight of candidate appeals against rejected or limited skill evidence decisions."
        action={
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="btn btn-secondary"
            style={{ borderColor: '#e9e0c9', background: '#ffffff', color: '#854d0e', display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        }
      />

      <div className="grid-3">
        <div className="card" style={{ borderTop: '3px solid #b8860b', padding: '18px 20px' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Total Appeals</div>
          <div style={{ fontSize: 28, fontWeight: 800, color: '#1c1917', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>{appeals.length}</div>
          <div style={{ fontSize: 12, color: '#78716c', marginTop: 2 }}>Recorded across all companies</div>
        </div>
        <div className="card" style={{ borderTop: '3px solid #d4af37', padding: '18px 20px' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Open / Under Review</div>
          <div style={{ fontSize: 28, fontWeight: 800, color: '#854d0e', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>{openCount}</div>
          <div style={{ fontSize: 12, color: '#78716c', marginTop: 2 }}>Awaiting company review</div>
        </div>
        <div className="card" style={{ borderTop: '3px solid #e9e0c9', padding: '18px 20px' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#78716c', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Resolved</div>
          <div style={{ fontSize: 28, fontWeight: 800, color: '#1c1917', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>{resolvedCount}</div>
          <div style={{ fontSize: 12, color: '#78716c', marginTop: 2 }}>Upheld or reversed decisions</div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(['ALL', 'OPEN', 'RESOLVED'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={filter === tab ? 'btn btn-gold btn-sm' : 'btn btn-secondary btn-sm'}
            style={filter === tab ? undefined : { borderColor: '#e9e0c9', background: '#ffffff', color: '#44403c' }}
          >
            {tab === 'ALL' ? `All (${appeals.length})` : tab === 'OPEN' ? `Open (${openCount})` : `Resolved (${resolvedCount})`}
          </button>
        ))}
      </div>

      {error && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px', borderRadius: 10, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: 13 }}>
          <AlertCircle size={15} /> {error}
        </div>
      )}

      {!error && loading && appeals.length === 0 && (
        <div className="card" style={{ padding: 40, textAlign: 'center', color: '#854d0e' }}>
          <div className="spinner" style={{ margin: '0 auto 10px' }} />
          Loading verification appeals…
        </div>
      )}

      {!error && !loading && visible.length === 0 && (
        <div className="card" style={{ padding: '44px 24px', textAlign: 'center' }}>
          <div style={{ width: 46, height: 46, borderRadius: 12, background: '#fffbeb', border: '1px solid #fde68a', color: '#b8860b', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
            <Gavel size={22} />
          </div>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#1c1917' }}>No verification appeals in this view</div>
          <p style={{ fontSize: 13, color: '#78716c', maxWidth: 440, margin: '6px auto 0' }}>
            When candidates appeal a rejected or limited evidence decision, their case and company resolution notes appear here.
          </p>
        </div>
      )}

      {!error && visible.length > 0 && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="table-wrapper" style={{ boxShadow: 'none', border: 'none' }}>
            <table>
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th>Evidence & Company</th>
                  <th>Appeal Reason</th>
                  <th>Status</th>
                  <th>Submitted</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((ap) => {
                  const isOpen = ['OPEN', 'UNDER_REVIEW'].includes(ap.status);
                  const safeUrl = ap.supportingUrl && /^https?:\/\//i.test(ap.supportingUrl);
                  return (
                    <tr key={ap.id}>
                      <td>
                        <div style={{ fontWeight: 700, color: '#1c1917' }}>{ap.candidateName}</div>
                        <div style={{ fontSize: 11.5, color: '#78716c' }}>{ap.candidateEmail}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: '#1c1917' }}>{ap.evidenceTitle}</div>
                        <div style={{ fontSize: 11.5, color: '#78716c' }}>{ap.companyName}</div>
                      </td>
                      <td style={{ whiteSpace: 'normal', maxWidth: 320 }}>
                        <div style={{ fontSize: 12.5, color: '#44403c' }}>{ap.reason}</div>
                        {ap.resolutionNote && (
                          <div style={{ fontSize: 11.5, color: '#854d0e', marginTop: 4 }}>
                            <strong>Resolution:</strong> {ap.resolutionNote}
                          </div>
                        )}
                        {safeUrl && (
                          <a
                            href={ap.supportingUrl!}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: '#b8860b', fontWeight: 600, marginTop: 4 }}
                          >
                            Supporting link <ExternalLink size={11} />
                          </a>
                        )}
                      </td>
                      <td>
                        <span
                          className="badge"
                          style={{
                            background: isOpen ? '#fef3c7' : '#fffdf7',
                            color: isOpen ? '#854d0e' : '#44403c',
                            border: `1px solid ${isOpen ? '#d4af37' : '#e9e0c9'}`,
                          }}
                        >
                          {ap.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="td-muted">{ap.createdAt ? new Date(ap.createdAt).toLocaleDateString() : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
