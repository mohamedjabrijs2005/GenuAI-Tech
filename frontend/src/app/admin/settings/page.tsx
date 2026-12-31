'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Settings, RefreshCw, ShieldCheck, CheckCircle2, AlertCircle, Scale, Clock, EyeOff } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import api from '@/lib/api';

interface RulesResponse {
  environment: Record<string, string | boolean>;
  rules: {
    blindScreening: { revealDecisions: string[] };
    decisionFlow: Record<string, string[]>;
    reconsideration: { waitDays: number; maxRetakes: number };
    rejectionReasons: Array<{ code: string; label: string; candidateText: string; fixable: boolean }>;
    jobAlerts: { thresholdPct: number; digestFrequencies: string[] };
    targetQuotas: Record<string, { maxActive: number | null; maxCreatedInWindow: number | null; windowDays: number | null }>;
    scorecardCriteria: Array<{ key: string; label: string; weight: number }>;
    rescheduleGuardrails: { maxDaysAhead: number; minDurationMins: number; maxDurationMins: number };
  };
}

export default function AdminSettingsPage() {
  const [data, setData] = useState<RulesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/admin/settings/rules');
      setData(res.data);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Could not load platform configuration.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const envItems = data
    ? [
        { label: 'Database URL Configured', ok: Boolean(data.environment.databaseConfigured) },
        { label: 'JWT Secret Strong (32+ chars)', ok: Boolean(data.environment.jwtSecretStrong) },
        { label: 'Google OAuth Configured', ok: Boolean(data.environment.googleOAuthConfigured) },
        { label: 'Frontend URL Configured', ok: Boolean(data.environment.frontendUrlConfigured) },
        { label: 'Email Provider Configured', ok: Boolean(data.environment.smtpOrGmailConfigured) },
      ]
    : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <PageHeader
        title="Platform Configuration & Rules"
        subtitle="Read-only view of the live rule engines and environment readiness enforced across GenuAI."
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

      {error && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '12px 16px',
            borderRadius: 10,
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: 13,
          }}
        >
          <AlertCircle size={15} /> {error}
        </div>
      )}

      {loading && !data && (
        <div className="card" style={{ textAlign: 'center', color: '#854d0e', padding: 44 }}>
          <div className="spinner" style={{ margin: '0 auto 10px' }} />
          Loading platform rules…
        </div>
      )}

      {data && (
        <>
          <div className="card" style={{ padding: '20px 24px', borderTop: '3px solid #b8860b', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="card-header" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="card-title">Environment Readiness</h2>
                <p className="card-subtitle">Boolean readiness checks only — secret values are never exposed in the UI</p>
              </div>
              <Settings size={18} color="#b8860b" />
            </div>
            <div className="grid-3">
              {envItems.map((item) => (
                <div
                  key={item.label}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: '1px solid #e9e0c9',
                    background: item.ok ? '#fffbeb' : '#ffffff',
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 600, color: '#1c1917' }}>{item.label}</span>
                  {item.ok ? (
                    <span className="badge badge-gold" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <CheckCircle2 size={12} /> Ready
                    </span>
                  ) : (
                    <span className="badge badge-gray">Unset</span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="grid-2">
            <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div>
                  <h2 className="card-title">Blind Screening Reveal Gate</h2>
                  <p className="card-subtitle">Identity remains HMAC-masked until one of these decisions is recorded</p>
                </div>
                <EyeOff size={18} color="#b8860b" />
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {data.rules.blindScreening.revealDecisions.map((d) => (
                  <span key={d} className="badge badge-gold" style={{ padding: '5px 11px', fontSize: 11.5 }}>{d.replace(/_/g, ' ')}</span>
                ))}
              </div>
            </div>

            <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div>
                  <h2 className="card-title">Reconsideration &amp; Scheduling Rules</h2>
                  <p className="card-subtitle">Live guardrails preventing spam while preserving fair second chances</p>
                </div>
                <Clock size={18} color="#b8860b" />
              </div>
              <div className="grid-2" style={{ gap: 12 }}>
                <div style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid #e9e0c9', background: '#fffdf7' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Retake Wait</div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: '#1c1917', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{data.rules.reconsideration.waitDays} days</div>
                  <div style={{ fontSize: 12, color: '#78716c', marginTop: 2 }}>Max {data.rules.reconsideration.maxRetakes} attempts / role</div>
                </div>
                <div style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid #e9e0c9', background: '#fffdf7' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Job Alert Threshold</div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: '#1c1917', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{data.rules.jobAlerts.thresholdPct}%</div>
                  <div style={{ fontSize: 12, color: '#78716c', marginTop: 2 }}>Confirmed required skills</div>
                </div>
                <div style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid #e9e0c9', background: '#fffdf7' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Reschedule Window</div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: '#1c1917', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{data.rules.rescheduleGuardrails.maxDaysAhead} days</div>
                  <div style={{ fontSize: 12, color: '#78716c', marginTop: 2 }}>{data.rules.rescheduleGuardrails.minDurationMins}–{data.rules.rescheduleGuardrails.maxDurationMins} min duration</div>
                </div>
                <div style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid #e9e0c9', background: '#fffdf7' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Focus Quotas</div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: '#1c1917', marginTop: 6 }}>
                    Free: {data.rules.targetQuotas.free?.maxActive ?? 1} active
                  </div>
                  <div style={{ fontSize: 12, color: '#78716c', marginTop: 2 }}>
                    Pro: {data.rules.targetQuotas.pro?.maxCreatedInWindow ?? 3} / {data.rules.targetQuotas.pro?.windowDays ?? 90} days
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div>
                  <h2 className="card-title">Structured Rejection Reasons</h2>
                  <p className="card-subtitle">Requirement-focused reasons only (never personal traits)</p>
                </div>
                <Scale size={18} color="#b8860b" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data.rules.rejectionReasons.map((r) => (
                  <div key={r.code} style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid #e9e0c9', background: '#ffffff' }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: '#854d0e', letterSpacing: '0.03em' }}>{r.code}</div>
                    <div style={{ fontSize: 13, color: '#1c1917', marginTop: 3, lineHeight: 1.45 }}>{r.candidateText}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div>
                  <h2 className="card-title">Interview Scorecard Weights</h2>
                  <p className="card-subtitle">Weighted rubric supporting human-led recommendations</p>
                </div>
                <ShieldCheck size={18} color="#b8860b" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data.rules.scorecardCriteria.map((c) => (
                  <div key={c.key} style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid #e9e0c9', background: '#ffffff' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 700, color: '#1c1917', marginBottom: 8 }}>
                      <span>{c.label}</span>
                      <span style={{ color: '#854d0e', fontVariantNumeric: 'tabular-nums' }}>{c.weight}%</span>
                    </div>
                    <div style={{ height: 7, background: '#fcf7e8', borderRadius: 99, overflow: 'hidden', border: '1px solid #efe5c8' }}>
                      <div style={{ width: `${c.weight}%`, height: '100%', background: 'linear-gradient(90deg, #b8860b, #d4af37)', borderRadius: 99 }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
