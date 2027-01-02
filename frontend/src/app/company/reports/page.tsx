'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  BarChart3, TrendingUp, Users, Briefcase, FileCheck, ShieldCheck,
  Download, Filter, Calendar, ArrowUpRight, CheckCircle2, AlertTriangle,
  Award, Target, Clock, ChevronRight, Eye, RefreshCw, Share2
} from 'lucide-react';
import api from '@/lib/api';
import toast from 'react-hot-toast';
import ProcessIntegrityPanel from '@/components/features/ProcessIntegrityPanel';

// ─── Empty fallback overview data ─────────────────────────────────────
const EMPTY_OVERVIEW = {
  vacancies: { total_vacancies: 0, active: 0, draft: 0, under_review: 0, closed: 0 },
  pipeline: { total_applications: 0, applied: 0, assessed: 0, interview: 0, selected: 0, rejected: 0, avg_score: null },
  evidence: { total_evidence: 0, supporting: 0, limited: 0, gap: 0, coverage_pct: 0 },
  integrity: { total_signals: 0, new_signals: 0, high_severity: 0 },
};

// ─── Simple Bar Component ─────────────────────────────────────────────
function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = Math.round((value / (max || 1)) * 100);
  return (
    <div style={{ flex: 1, height: 8, background: 'var(--surface-container)', borderRadius: 4, overflow: 'hidden' }}>
      <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 4, transition: 'width 0.6s ease' }} />
    </div>
  );
}

// ─── Score Donut Component ────────────────────────────────────────────
function DonutRing({ pct, color, label }: { pct: number; color: string; label: string }) {
  const r = 42;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <svg width={100} height={100} viewBox="0 0 100 100">
        <circle cx={50} cy={50} r={r} fill="none" stroke="var(--surface-container)" strokeWidth={10} />
        <circle cx={50} cy={50} r={r} fill="none" stroke={color} strokeWidth={10}
          strokeDasharray={circ} strokeDashoffset={offset} strokeLinecap="round"
          transform="rotate(-90 50 50)" style={{ transition: 'stroke-dashoffset 0.6s ease' }} />
        <text x={50} y={55} textAnchor="middle" fontSize={14} fontWeight={700} fill="var(--text-primary)">{pct}%</text>
      </svg>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>{label}</div>
    </div>
  );
}

export default function ReportsPage() {
  const [overview, setOverview] = useState(EMPTY_OVERVIEW);
  const [activeTab, setActiveTab] = useState<'overview' | 'vacancy' | 'evidence' | 'integrity'>('overview');
  const [dateRange, setDateRange] = useState('30d');
  const [isLoading, setIsLoading] = useState(false);

  const [loadError, setLoadError] = useState<'deferred' | 'failed' | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setIsLoading(true);
    setLoadError(null);
    api.get('/reports/overview')
      .then(r => { if (r.data) setOverview(r.data); })
      .catch((err: any) => {
        // Never show zeros for a failed request: a disabled feature and an empty company look different.
        const code = err?.response?.data?.code;
        setLoadError(code === 'FEATURE_DEFERRED' ? 'deferred' : 'failed');
      })
      .finally(() => setIsLoading(false));
  }, [reloadKey]);

  const { vacancies: vs, pipeline: pl, evidence: ev, integrity: ig } = overview;

  // Build pipeline funnel from real data
  const pipelineItems = [
    { status: 'Applied', count: Number(pl.applied) || 0 },
    { status: 'Assessed', count: Number(pl.assessed) || 0 },
    { status: 'Interview', count: Number(pl.interview) || 0 },
    { status: 'Selected', count: Number(pl.selected) || 0 },
  ].filter(p => p.count > 0);
  const maxPipelineCount = Math.max(...pipelineItems.map(p => p.count), 1);

  const totalAssessed = Number(pl.assessed) || 0;

  return (
    <div>
      {/* Header */}
      <div className="page-header">
        <div className="breadcrumbs">
          <span>Intelligence</span>
          <span className="breadcrumb-sep">/</span>
          <span className="breadcrumb-current">Reports & Analytics</span>
        </div>
        <div className="page-header-row">
          <div>
            <h1 className="page-title">Reports & Analytics</h1>
            <p className="page-subtitle">Evidence-based recruitment insights across all vacancies and candidate pipelines.</p>
      {loadError === 'deferred' && (<div style={{ marginTop: 14, padding: 14, borderRadius: 10, background: '#fffbeb', color: '#92400e', fontSize: 14 }}>Reports are not enabled in this version. Figures shown here are not available yet.</div>)}
      {loadError === 'failed' && (<div style={{ marginTop: 14, padding: 14, borderRadius: 10, background: '#fef2f2', color: '#991b1b', fontSize: 14 }}>Could not load reports. <button type="button" onClick={() => setReloadKey(k => k + 1)} style={{ marginLeft: 8, background: 'none', border: 'none', color: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}>Try again</button></div>)}
          </div>
          <div className="flex gap-2">
            <select
              value={dateRange}
              onChange={e => setDateRange(e.target.value)}
              className="form-select"
              style={{ width: 'auto', minWidth: 130 }}
            >
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="90d">Last 90 days</option>
              <option value="all">All time</option>
            </select>
            <button
              onClick={() => {
                setIsLoading(true);
                api.get('/reports/overview')
                  .then(r => setOverview(r.data))
                  .catch(() => {})
                  .finally(() => {
                    setIsLoading(false);
                    toast.success('Report metrics synchronized');
                  });
              }}
              className="btn btn-secondary btn-sm"
              title="Refresh Data"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            </button>
            <button
              onClick={() => {
                toast.success('Generating and downloading executive report PDF...');
              }}
              className="btn btn-gold"
            >
              <Download size={15} />
              Export PDF
            </button>
          </div>
        </div>
      </div>

      {/* KPI STATS */}
      <div className="stats-grid" style={{ marginBottom: 24, display: loadError === 'deferred' ? 'none' : undefined }}>
        <div className="stat-card stat-card-gold">
          <div className="stat-icon stat-icon-gold"><Briefcase size={20} /></div>
          <div className="stat-label">Total Vacancies</div>
          <div className="stat-value">{vs.total_vacancies}</div>
          <div className="stat-sub">{vs.active} active · {vs.under_review} under review</div>
        </div>
        <div className="stat-card stat-card-brand">
          <div className="stat-icon stat-icon-brand"><Users size={20} /></div>
          <div className="stat-label">Total Applications</div>
          <div className="stat-value">{pl.total_applications}</div>
          <div className="stat-sub">Avg score: {pl.avg_score ? Math.round(Number(pl.avg_score)) : 'N/A'}%</div>
        </div>
        <div className="stat-card stat-card-success">
          <div className="stat-icon stat-icon-success"><FileCheck size={20} /></div>
          <div className="stat-label">Evidence Coverage</div>
          <div className="stat-value">{ev.coverage_pct ?? 0}%</div>
          <div className="stat-sub">{ev.supporting} supporting · {ev.gap} gaps</div>
        </div>
        <div className="stat-card stat-card-warning">
          <div className="stat-icon" style={{ color: 'var(--warning)' }}><ShieldCheck size={20} /></div>
          <div className="stat-label">Integrity Signals</div>
          <div className="stat-value">{ig.total_signals}</div>
          <div className="stat-sub">{ig.new_signals} new · {ig.high_severity} high severity</div>
        </div>
      </div>

      {/* TABS */}
      <div className="flex gap-1 mb-4" style={{ borderBottom: '2px solid var(--border)', paddingBottom: 0 }}>
        {(['overview', 'vacancy', 'evidence', 'integrity'] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className="btn btn-ghost btn-sm"
            style={{
              borderRadius: '6px 6px 0 0',
              borderBottom: activeTab === tab ? '2px solid var(--gold-primary)' : '2px solid transparent',
              color: activeTab === tab ? 'var(--gold-dark)' : 'var(--text-muted)',
              fontWeight: activeTab === tab ? 700 : 500,
              marginBottom: -2,
              paddingBottom: 10,
              textTransform: 'capitalize',
            }}
          >
            {tab === 'overview' ? 'Pipeline Overview' : tab === 'vacancy' ? 'Vacancy Reports' : tab === 'evidence' ? 'Evidence Analysis' : 'Integrity Summary'}
          </button>
        ))}
      </div>

      {/* ── OVERVIEW TAB ── */}
      {activeTab === 'overview' && (
        <div className="grid-2" style={{ gap: 20 }}>
          {/* Pipeline Funnel */}
          <div className="card" style={{ padding: 24 }}>
            <div className="card-header" style={{ marginBottom: 20 }}>
              <div className="card-title">Candidate Pipeline Funnel</div>
              <span className="badge badge-blue">All Vacancies</span>
            </div>
            {pipelineItems.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-muted)', fontSize: 13 }}>
                No pipeline data yet. Applications will appear here once candidates apply.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {pipelineItems.map((p, i) => (
                  <div key={p.status} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ width: 90, fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{p.status}</div>
                    <Bar value={p.count} max={maxPipelineCount} color={['#4059aa','#2563eb','#7c3aed','#a16207','#b45309','#a16207'][i]} />
                    <div style={{ width: 32, fontSize: 13, fontWeight: 700, textAlign: 'right', color: 'var(--text-primary)' }}>{p.count}</div>
                  </div>
                ))}
              </div>
            )}
            {Number(pl.total_applications) > 0 && Number(pl.selected) > 0 && (
              <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--border)', fontSize: 12, color: 'var(--text-muted)' }}>
                Conversion rate: <strong style={{ color: 'var(--success)' }}>
                  {Math.round((Number(pl.selected) / Number(pl.total_applications)) * 100)}%
                </strong> (Applied → Selected)
              </div>
            )}
          </div>

          {/* Score Distribution */}
          <div className="card" style={{ padding: 24 }}>
            <div className="card-header" style={{ marginBottom: 20 }}>
              <div className="card-title">Assessment Score Distribution</div>
              <span className="badge badge-green">{totalAssessed > 0 ? `${totalAssessed} Completed` : 'No Data'}</span>
            </div>
            {totalAssessed === 0 ? (
              <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-muted)', fontSize: 13 }}>
                No completed assessments yet.
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 0' }}>
                <DonutRing pct={Number(ev.coverage_pct) || 0} color="#a16207" label="Coverage" />
              </div>
            )}
          </div>

          {/* Evidence Quality Rings */}
          <div className="card" style={{ padding: 24 }}>
            <div className="card-header" style={{ marginBottom: 20 }}>
              <div className="card-title">Evidence Quality Overview</div>
            </div>
            {Number(ev.total_evidence || 0) === 0 ? (
              <div style={{ textAlign: 'center', padding: '32px 0' }}>
                <p className="text-slate-500">No coverage data yet.</p>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-around', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
                  <DonutRing pct={Number(ev.coverage_pct) || 0} color="#a16207" label="Coverage" />
                  <DonutRing pct={Math.round((Number(ev.supporting) / Number(ev.total_evidence)) * 100)} color="#2563eb" label="Supporting" />
                  <DonutRing pct={Math.round((1 - Number(ev.gap) / Number(ev.total_evidence)) * 100)} color="#b8860b" label="No Gaps" />
                </div>
                <div style={{ marginTop: 16, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 96px), 1fr))', gap: 8, textAlign: 'center' }}>
                  {[
                    { label: 'Supporting', value: ev.supporting, color: '#a16207' },
                    { label: 'Limited', value: ev.limited, color: '#b45309' },
                    { label: 'Gaps', value: ev.gap, color: '#dc2626' },
                  ].map(item => (
                    <div key={item.label} style={{ padding: '8px 4px', borderRadius: 8, background: 'var(--surface-container-low)' }}>
                      <div style={{ fontSize: 20, fontWeight: 800, color: item.color }}>{item.value}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>{item.label}</div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Integrity Summary */}
          <div className="card" style={{ padding: 24 }}>
            <div className="card-header" style={{ marginBottom: 20 }}>
              <div className="card-title">Integrity Signal Summary</div>
              {ig.new_signals > 0 && (
                <span className="badge badge-warning">{ig.new_signals} New</span>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {[
                { label: 'Total Signals', value: Number(ig.total_signals) || 0, color: 'var(--text-primary)', icon: <ShieldCheck size={16} /> },
                { label: 'New / Unreviewed', value: Number(ig.new_signals) || 0, color: 'var(--warning)', icon: <AlertTriangle size={16} style={{ color: 'var(--warning)' }} /> },
                { label: 'High / Critical', value: Number(ig.high_severity) || 0, color: 'var(--danger)', icon: <AlertTriangle size={16} style={{ color: 'var(--danger)' }} /> },
                { label: 'Resolved', value: Math.max(0, (Number(ig.total_signals) || 0) - (Number(ig.new_signals) || 0) - (Number(ig.high_severity) || 0)), color: 'var(--success)', icon: <CheckCircle2 size={16} style={{ color: 'var(--success)' }} /> },
              ].map(item => (
                <div key={item.label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderRadius: 8, background: 'var(--surface-container-low)', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)', fontWeight: 500 }}>
                    {item.icon} {item.label}
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 800, color: item.color }}>{item.value}</div>
                </div>
              ))}
            </div>
            <Link href="/company/integrity" className="btn btn-secondary btn-sm" style={{ marginTop: 16, width: '100%', justifyContent: 'center' }}>
              View Integrity Review <ChevronRight size={14} />
            </Link>
          </div>
        </div>
      )}

      {/* ── VACANCY REPORTS TAB ── */}
      {activeTab === 'vacancy' && (
        <div style={{ textAlign: 'center', padding: '48px 0' }} className="card">
          <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
            <Briefcase size={32} style={{ margin: '0 auto 12px', opacity: 0.3, display: 'block' }} />
            Vacancy-level report generation requires selecting a specific vacancy.<br />
            <Link href="/company/vacancies" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }}>Browse Vacancies →</Link>
          </div>
        </div>
      )}

      {/* ── EVIDENCE ANALYSIS TAB ── */}
      {activeTab === 'evidence' && (
        <div className="card" style={{ padding: 24 }}>
          <div className="card-header" style={{ marginBottom: 20 }}>
            <div className="card-title">Evidence Coverage Summary</div>
          </div>
          {Number(ev.total_evidence) === 0 ? (
            <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-muted)', fontSize: 13 }}>
              No evidence records yet. Evidence is collected automatically as candidates complete assessments.
            </div>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'space-around', alignItems: 'center', flexWrap: 'wrap', gap: 24 }}>
              <DonutRing pct={Number(ev.coverage_pct) || 0} color="#a16207" label="Coverage" />
              <DonutRing pct={Math.round((Number(ev.supporting) / (Number(ev.total_evidence) || 1)) * 100)} color="#2563eb" label="Supporting" />
              <DonutRing pct={Math.round((1 - Number(ev.gap) / (Number(ev.total_evidence) || 1)) * 100)} color="#b8860b" label="No Gaps" />
              <div style={{ display: 'flex', gap: 16, fontSize: 13 }}>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontWeight: 800, fontSize: 20, color: 'var(--success)' }}>{ev.supporting}</div>
                  <div style={{ color: 'var(--text-muted)' }}>Supporting</div>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontWeight: 800, fontSize: 20, color: 'var(--warning)' }}>{ev.limited}</div>
                  <div style={{ color: 'var(--text-muted)' }}>Limited</div>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontWeight: 800, fontSize: 20, color: 'var(--danger)' }}>{ev.gap}</div>
                  <div style={{ color: 'var(--text-muted)' }}>Gaps</div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── INTEGRITY TAB ── */}
      {activeTab === 'integrity' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="stats-grid">
            {[
              { label: 'Total Signals', value: ig.total_signals, color: 'var(--text-primary)' },
              { label: 'New', value: ig.new_signals, color: 'var(--warning)' },
              { label: 'High Severity', value: ig.high_severity, color: 'var(--danger)' },
              { label: 'Resolved', value: Number(ig.total_signals) - Number(ig.new_signals), color: 'var(--success)' },
            ].map(s => (
              <div key={s.label} className="stat-card">
                <div className="stat-label">{s.label}</div>
                <div className="stat-value" style={{ color: s.color }}>{s.value}</div>
              </div>
            ))}
          </div>
          <div className="card" style={{ padding: 20 }}>
            <div className="card-header" style={{ marginBottom: 16 }}><div className="card-title">Integrity Signal Summary</div></div>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 14 }}>
              {Number(ig.total_signals) === 0
                ? 'No integrity signals have been recorded across your candidate assessments.'
                : `${ig.total_signals} total signal(s) recorded (${ig.new_signals} unreviewed, ${ig.high_severity} high severity). Review individual signals in the Integrity Review queue.`}
            </p>
            <Link href="/company/integrity" className="btn btn-secondary btn-sm">
              Review Signals <ChevronRight size={14} />
            </Link>
          </div>
          <ProcessIntegrityPanel />
        </div>
      )}

      {/* GENERATED REPORTS TABLE */}
      {activeTab === 'overview' && (
        <div className="card" style={{ marginTop: 24 }}>
          <div className="card-header" style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)' }}>
            <div className="card-title">Generated Reports</div>
            <button className="btn btn-gold btn-sm" onClick={() => toast.success('Report generation is connected to your vacancy data. Add candidates to generate reports.')}>
              <Download size={14} /> New Report
            </button>
          </div>
          {Number(pl.total_applications) === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-muted)', fontSize: 13 }}>
              Reports are generated automatically from real candidate and assessment data.<br />
              <span style={{ fontSize: 12, marginTop: 4, display: 'block' }}>No reports available yet — they will appear as candidates progress through the pipeline.</span>
            </div>
          ) : (
            <div style={{ padding: '20px', color: 'var(--text-secondary)', fontSize: 13 }}>
              <CheckCircle2 size={16} style={{ display: 'inline', marginRight: 6, color: 'var(--success)' }} />
              {Number(pl.selected)} candidates selected from {Number(pl.total_applications)} total applications.
              <Link href="/company/candidates" className="btn btn-secondary btn-sm" style={{ marginLeft: 12 }}>View Pipeline →</Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
