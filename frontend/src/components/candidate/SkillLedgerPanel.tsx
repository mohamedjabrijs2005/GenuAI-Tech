'use client';

import React, { useEffect, useState } from 'react';
import { ListChecks } from 'lucide-react';
import Link from 'next/link';
import api from '@/lib/api';

type Item = { skill: string; level: 'verified' | 'assessed' | 'claimed' | 'unconfirmed'; count: number; nextStep: string | null };
type Summary = Record<Item['level'], number>;

const LABEL: Record<Item['level'], string> = {
  verified: 'Verified',
  assessed: 'Assessed',
  claimed: 'Claimed',
  unconfirmed: 'Not confirmed',
};

const COLOR: Record<Item['level'], { bg: string; fg: string }> = {
  verified: { bg: '#dcfce7', fg: '#166534' },
  assessed: { bg: '#e0f2fe', fg: '#075985' },
  claimed: { bg: '#fef3c7', fg: '#92400e' },
  unconfirmed: { bg: '#f1f5f9', fg: '#475569' },
};

export default function SkillLedgerPanel() {
  const [items, setItems] = useState<Item[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Item['level'] | 'all'>('all');
  const shown = filter === 'all' ? items : items.filter((i) => i.level === filter);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .get('/candidate-portal/skill-ledger')
        .then((res) => {
          if (cancelled) return;
          setItems(Array.isArray(res.data?.items) ? res.data.items : []);
          setSummary(res.data?.summary || null);
          setFailed(false);
        })
        .catch(() => !cancelled && setFailed(true))
        .finally(() => !cancelled && setLoading(false));
    load();
    window.addEventListener('genuai:profile-changed', load);
    return () => {
      cancelled = true;
      window.removeEventListener('genuai:profile-changed', load);
    };
  }, []);

  if (failed) return null;

  return (
    <div className="card" style={{ padding: '20px 24px' }}>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 800, margin: '0 0 6px', color: 'var(--text-primary)' }}>
        <ListChecks size={17} style={{ color: '#0f766e' }} /> Skill ledger
      </h2>
      <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', margin: '0 0 14px' }}>
        What you have proven, what is still a claim, and the next step for each skill.{' '}
        {summary && items.length > 0 && <strong>{summary.verified} of {items.length} verified.</strong>}
      </p>

      {summary && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
          {(Object.keys(LABEL) as Item['level'][]).map((l) => (
            <span key={l} style={{ fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 999, background: COLOR[l].bg, color: COLOR[l].fg }}>
              {LABEL[l]}: {summary[l]}
            </span>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
        {(['all', ...(Object.keys(LABEL) as Item['level'][])] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            style={{ fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 999, border: '1px solid #e2e8f0', background: filter === f ? '#0f172a' : '#fff', color: filter === f ? '#fff' : '#334155', cursor: 'pointer' }}
          >
            {f === 'all' ? 'All' : LABEL[f]}
          </button>
        ))}
      </div>

      {loading ? (
        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Loading your skills…</div>
      ) : items.length === 0 ? (
        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>No skills yet. Upload a resume and confirm the skills you have.</div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {shown.map((i) => (
            <li key={i.skill} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start', border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 12px' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {i.skill}
                  {i.count > 1 && <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', marginLeft: 6 }}>listed {i.count}×</span>}
                </div>
                {i.nextStep && (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                    {i.nextStep}
                    {i.level === 'claimed' && (
                      <> <Link href="/candidate/assessment" style={{ fontWeight: 700, color: '#1d4ed8' }}>Start →</Link></>
                    )}
                  </div>
                )}
              </div>
              <span style={{ fontSize: 11.5, fontWeight: 700, padding: '3px 9px', borderRadius: 999, whiteSpace: 'nowrap', background: COLOR[i.level].bg, color: COLOR[i.level].fg }}>
                {LABEL[i.level]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
