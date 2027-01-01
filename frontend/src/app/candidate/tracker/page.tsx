'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import api from '@/lib/api';

type Application = {
  id: string;
  status: string;
  verification_status: string | null;
  created_at: string;
  vacancy_id: string;
  vacancy_title: string;
  company_name: string | null;
  location: string | null;
  work_mode: string | null;
};

type Interest = {
  target_id: string;
  target_status: string;
  targeted_at: string;
  vacancy_id: string;
  vacancy_title: string;
  company_name: string | null;
  location: string | null;
  work_mode: string | null;
};

type TargetRow = {
  target_id: string;
  vacancy_id: string;
  vacancy_title: string;
  company_name: string | null;
  location: string | null;
  work_mode: string | null;
  status: 'Applied' | 'Shortlisted' | 'Rejected' | 'On Hold' | string;
  decision: string;
  decision_reason: string | null;
  decided_at: string | null;
  applied_at: string;
  snapshot_id: string | null;
};

const TARGET_STATUSES: string[] = ['Applied', 'Shortlisted', 'On Hold', 'Rejected'];

const STAGES: { key: string; label: string }[] = [
  { key: 'Applied', label: 'Applied' },
  { key: 'Review', label: 'In review' },
  { key: 'Interview', label: 'Interview' },
  { key: 'Decision', label: 'Decision' },
  { key: 'Selected', label: 'Selected' },
  { key: 'Rejected', label: 'Not selected' },
  { key: 'Withdrawn', label: 'Withdrawn' },
];

const pill = (text: string): React.CSSProperties => {
  const base: React.CSSProperties = {
    fontSize: 11,
    fontWeight: 700,
    padding: '3px 9px',
    borderRadius: 999,
    whiteSpace: 'nowrap',
  };
  if (text === 'Shortlisted') return { ...base, background: '#fef3c7', color: '#854d0e', border: '1px solid #d4af37' };
  if (text === 'On Hold') return { ...base, background: '#fffbeb', color: '#92400e', border: '1px solid #fcd34d' };
  if (text === 'Rejected') return { ...base, background: '#fee2e2', color: '#991b1b', border: '1px solid #fca5a5' };
  return { ...base, background: '#f8fafc', color: '#334155', border: '1px solid #cbd5e1' };
};

export default function CandidateTrackerPage() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [interests, setInterests] = useState<Interest[]>([]);
  const [targets, setTargets] = useState<TargetRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const matches = (title: string, company: string | null) =>
    !q || title.toLowerCase().includes(q) || (company || '').toLowerCase().includes(q);
  const shownInterests = useMemo(() => interests.filter((i) => matches(i.vacancy_title, i.company_name)), [interests, q]);
  const shownTargets = useMemo(() => targets.filter((t) => matches(t.vacancy_title, t.company_name)), [targets, q]);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .get('/candidate-portal/tracker')
        .then((res) => {
          if (cancelled) return;
          setApplications(res.data?.applications || []);
          setInterests(res.data?.interests || []);
          setTargets(res.data?.targets || []);
          setError(null);
        })
        .catch((e) => {
          if (!cancelled) setError(e?.response?.data?.error || 'Could not load your tracker.');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    load();
    // Refresh when this tab changes a target or resume, so the tracker stays current.
    window.addEventListener('genuai:profile-changed', load);
    return () => {
      cancelled = true;
      window.removeEventListener('genuai:profile-changed', load);
    };
  }, []);

  const byStage = (key: string) => applications.filter((a) => a.status === key);
  const targetCount = (status: string) => targets.filter((t) => t.status === status).length;
  const known = new Set(STAGES.map((s) => s.key));
  const otherStage = applications.filter((a) => !known.has(a.status));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 1000, margin: '0 auto' }}>
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>Application tracker</h1>
        <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '6px 0 0' }}>
          Track your applications and see recruiter decisions with reasons.
        </p>
      </div>

      {loading && <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Loading your tracker…</div>}
      {error && <div style={{ fontSize: 13, color: '#b91c1c' }}>{error}</div>}

      {!loading && !error && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {TARGET_STATUSES.map((label) => (
              <div key={label} className="card" style={{ padding: '10px 14px', minWidth: 110 }}>
                <div style={{ fontSize: 20, fontWeight: 800 }}>{targetCount(label)}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{label}</div>
              </div>
            ))}
          </div>

          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by role or company"
            aria-label="Search your tracker"
            style={{ padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 10, fontSize: 13, maxWidth: 360 }}
          />

          <section className="card" style={{ padding: 20 }}>
            <h2 style={{ fontSize: 14, fontWeight: 800, margin: '0 0 12px' }}>My Applications ({targets.length})</h2>
            {shownTargets.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>No applications yet. Apply to a vacancy to track its status here.</div>
            ) : (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {shownTargets.map((t) => (
                  <li
                    key={t.target_id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 12,
                      alignItems: 'flex-start',
                      border: '1px solid #e9e0c9',
                      borderRadius: 10,
                      padding: '12px 14px',
                      background: '#ffffff',
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <Link href={`/candidate/targets/${t.target_id}`} style={{ fontSize: 13.5, fontWeight: 700, color: 'inherit', textDecoration: 'none' }}>
                        {t.vacancy_title}
                      </Link>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                        {t.company_name || 'Company'}
                        {t.location ? ` · ${t.location}` : ''}
                        {t.applied_at ? ` · applied ${new Date(t.applied_at).toLocaleDateString()}` : ''}
                      </div>
                      {t.decision_reason && (
                        <div style={{ fontSize: 12, color: '#334155', marginTop: 6, background: '#fffdf7', border: '1px solid #f3e8c8', borderRadius: 8, padding: '6px 10px' }}>
                          <strong>Reason:</strong> {t.decision_reason}
                        </div>
                      )}
                    </div>
                    <span style={pill(t.status)}>{t.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {interests.length > 0 && targets.length === 0 && (
            <section className="card" style={{ padding: 20 }}>
              <h2 style={{ fontSize: 14, fontWeight: 800, margin: '0 0 12px' }}>Interested, not yet applied ({interests.length})</h2>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {shownInterests.map((i) => (
                  <li key={i.target_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 12px' }}>
                    <div>
                      <Link href={`/candidate/vacancies/${i.vacancy_id}`} style={{ fontSize: 13.5, fontWeight: 700, color: 'inherit', textDecoration: 'none' }}>{i.vacancy_title}</Link>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{i.company_name || 'Company'}{i.location ? ` · ${i.location}` : ''}</div>
                    </div>
                    <span style={pill('')}>{i.target_status === 'PREPARING' ? 'Preparing' : 'Targeted'}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {STAGES.map((stage) => {
            const rows = byStage(stage.key);
            if (rows.length === 0) return null;
            return (
              <section key={stage.key} className="card" style={{ padding: 20 }}>
                <h2 style={{ fontSize: 14, fontWeight: 800, margin: '0 0 12px' }}>{stage.label} ({rows.length})</h2>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {rows.filter((a) => matches(a.vacancy_title, a.company_name)).map((a) => (
                    <li key={a.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 12px' }}>
                      <div>
                        <Link href={`/candidate/vacancies/${a.vacancy_id}`} style={{ fontSize: 13.5, fontWeight: 700, color: 'inherit', textDecoration: 'none' }}>{a.vacancy_title}</Link>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {a.company_name || 'Company'} · applied {new Date(a.created_at).toLocaleDateString()}
                        </div>
                      </div>
                      {a.verification_status && <span style={pill(a.verification_status)}>{a.verification_status}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}

          {otherStage.length > 0 && (
            <section className="card" style={{ padding: 20 }}>
              <h2 style={{ fontSize: 14, fontWeight: 800, margin: '0 0 12px' }}>Other ({otherStage.length})</h2>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {otherStage.map((a) => (
                  <li key={a.id} style={{ fontSize: 13 }}>
                    {a.vacancy_title} · <span style={{ color: 'var(--text-muted)' }}>{a.status}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
