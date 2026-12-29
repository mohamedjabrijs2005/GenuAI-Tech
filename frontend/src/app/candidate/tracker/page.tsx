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

const STAGES: { key: string; label: string }[] = [
  { key: 'Applied', label: 'Applied' },
  { key: 'Review', label: 'In review' },
  { key: 'Interview', label: 'Interview' },
  { key: 'Decision', label: 'Decision' },
  { key: 'Selected', label: 'Selected' },
  { key: 'Rejected', label: 'Not selected' },
  { key: 'Withdrawn', label: 'Withdrawn' },
];

const pill = (text: string): React.CSSProperties => ({
  fontSize: 11,
  fontWeight: 700,
  padding: '3px 8px',
  borderRadius: 999,
  background: '#f1f5f9',
  color: '#334155',
  whiteSpace: 'nowrap',
});

export default function CandidateTrackerPage() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [interests, setInterests] = useState<Interest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const matches = (title: string, company: string | null) =>
    !q || title.toLowerCase().includes(q) || (company || '').toLowerCase().includes(q);
  const shownInterests = useMemo(() => interests.filter((i) => matches(i.vacancy_title, i.company_name)), [interests, q]);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .get('/candidate-portal/tracker')
        .then((res) => {
          if (cancelled) return;
          setApplications(res.data?.applications || []);
          setInterests(res.data?.interests || []);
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
  const known = new Set(STAGES.map((s) => s.key));
  const otherStage = applications.filter((a) => !known.has(a.status));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 1000, margin: '0 auto' }}>
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>Application tracker</h1>
        <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '6px 0 0' }}>
          Every role you have applied to or targeted, in one place.
        </p>
      </div>

      {loading && <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Loading your tracker…</div>}
      {error && <div style={{ fontSize: 13, color: '#b91c1c' }}>{error}</div>}

      {!loading && !error && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {[
              { label: 'Interested', value: interests.length },
              { label: 'Applied', value: applications.length },
              { label: 'In review', value: byStage('Review').length },
              { label: 'Interview', value: byStage('Interview').length },
              { label: 'Selected', value: byStage('Selected').length },
            ].map((s) => (
              <div key={s.label} className="card" style={{ padding: '10px 14px', minWidth: 110 }}>
                <div style={{ fontSize: 20, fontWeight: 800 }}>{s.value}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{s.label}</div>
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
            <h2 style={{ fontSize: 14, fontWeight: 800, margin: '0 0 12px' }}>Interested, not yet applied ({interests.length})</h2>
            {interests.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>No roles waiting. Target a vacancy to track it here.</div>
            ) : (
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
            )}
          </section>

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

          {applications.length === 0 && interests.length === 0 && (
            <div className="card" style={{ padding: 20, fontSize: 13, color: 'var(--text-secondary)' }}>
              You have no applications yet. Explore vacancies and apply or target a role to start tracking.
            </div>
          )}
        </>
      )}
    </div>
  );
}
