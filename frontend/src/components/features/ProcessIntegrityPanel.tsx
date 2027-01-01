'use client';

import { useEffect, useState } from 'react';
import { Scale, CheckCircle2, AlertTriangle, Info, RefreshCw } from 'lucide-react';
import api from '@/lib/api';

interface IntegrityAlert {
  type: string;
  severity: 'review' | 'info' | string;
  candidateLabel: string;
  vacancyTitle: string;
  message: string;
}

interface ProcessIntegrityData {
  summary: {
    totalDecisions: number;
    structuredFeedbackRatePct: number | null;
    scorecardCompletionRatePct: number | null;
    decisionsWithUnreviewedEvidence: number;
    divergentInterviews: number;
    totalAlerts: number;
  };
  alerts: IntegrityAlert[];
  note: string;
}

export default function ProcessIntegrityPanel() {
  const [data, setData] = useState<ProcessIntegrityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = () => {
    setLoading(true);
    setError('');
    api.get('/reports/process-integrity')
      .then((res) => setData(res.data))
      .catch((err) => setError(err?.response?.data?.error || 'Could not load process integrity audit.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  return (
    <div className="card" style={{ padding: 20, border: '1px solid #e9e0c9', background: '#ffffff' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Scale size={18} style={{ color: '#b8860b' }} />
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 800, color: '#1c1917' }}>Hiring Process Integrity & Calibration</div>
            <div style={{ fontSize: 12, color: '#78716c' }}>Anonymized consistency checks across decisions, shared evidence, and scorecards.</div>
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="btn btn-secondary btn-sm"
          style={{ borderColor: '#e9e0c9', background: '#fffdf7', color: '#854d0e' }}
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {error && (
        <div style={{ padding: 12, borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: 12.5 }}>
          {error}
        </div>
      )}

      {!error && data && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
            {[
              {
                label: 'Structured Feedback Rate',
                value: data.summary.structuredFeedbackRatePct === null ? '—' : `${data.summary.structuredFeedbackRatePct}%`,
              },
              {
                label: 'Scorecard Completion',
                value: data.summary.scorecardCompletionRatePct === null ? '—' : `${data.summary.scorecardCompletionRatePct}%`,
              },
              {
                label: 'Unreviewed Evidence Decisions',
                value: String(data.summary.decisionsWithUnreviewedEvidence),
              },
              {
                label: 'Scorecard Divergences',
                value: String(data.summary.divergentInterviews),
              },
            ].map((item) => (
              <div key={item.label} style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid #e9e0c9', background: '#fffdf7' }}>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: '#78716c', textTransform: 'uppercase' }}>{item.label}</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: '#854d0e', marginTop: 2 }}>{item.value}</div>
              </div>
            ))}
          </div>

          {data.alerts.length === 0 ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', fontSize: 12.5, color: '#854d0e' }}>
              <CheckCircle2 size={15} /> No process consistency warnings detected across recorded decisions and scorecards.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {data.alerts.map((alert, idx) => {
                const isReview = alert.severity === 'review';
                return (
                  <div
                    key={`${alert.type}-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 8,
                      padding: '10px 12px',
                      borderRadius: 8,
                      background: isReview ? '#fef9c3' : '#fffdf7',
                      border: `1px solid ${isReview ? '#d4af37' : '#e9e0c9'}`,
                      fontSize: 12.5,
                      color: '#44403c',
                    }}
                  >
                    {isReview ? (
                      <AlertTriangle size={14} style={{ color: '#854d0e', flexShrink: 0, marginTop: 2 }} />
                    ) : (
                      <Info size={14} style={{ color: '#78716c', flexShrink: 0, marginTop: 2 }} />
                    )}
                    <div>
                      <strong style={{ color: '#1c1917' }}>{alert.candidateLabel}</strong> · {alert.vacancyTitle} — {alert.message}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div style={{ fontSize: 11, color: '#78716c' }}>{data.note}</div>
        </div>
      )}
    </div>
  );
}
