'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BellRing, ChevronRight } from 'lucide-react';
import api from '@/lib/api';
import toast from 'react-hot-toast';
import { useRealtimeEvent } from '@/contexts/RealtimeContext';

type Alert = {
  roleId: string;
  title: string;
  companyName: string | null;
  score: number;
  matched: string[];
  missing: string[];
};

const REFRESH_MS = 60_000;

export default function JobAlertsPanel() {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [threshold, setThreshold] = useState(50);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(() => {
    api
      .get('/candidate-portal/job-alerts')
      .then((res) => {
        setAlerts(Array.isArray(res.data?.alerts) ? res.data.alerts : []);
        setThreshold(res.data?.threshold ?? 50);
        setFailed(false);
        setUpdatedAt(new Date());
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, []);

  // Instant alert pushed by the server when a matching vacancy is published.
  useRealtimeEvent('job_alert', (event) => {
    const title = typeof event.title === 'string' ? event.title : 'a vacancy';
    toast.success(`New match: ${title}`, { duration: 6000 });
    load();
  });

  useEffect(() => {
    load();
    // Live refresh: on a timer, when the tab regains focus, and after resume or skill changes.
    const timer = window.setInterval(load, REFRESH_MS);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    window.addEventListener('genuai:profile-changed', load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('genuai:profile-changed', load);
    };
  }, [load]);

  if (failed) return null;

  return (
    <div className="card" style={{ padding: '20px 24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
        <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
          <BellRing size={17} style={{ color: '#b45309' }} /> New matches for you
        </h2>
        {updatedAt && (
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Updated {updatedAt.toLocaleTimeString()}</span>
        )}
      </div>

      {loading ? (
        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Checking open vacancies…</div>
      ) : alerts.length === 0 ? (
        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
          No vacancies match at least {threshold}% of your confirmed skills yet. New matches appear here automatically.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {alerts.map((a) => (
            <Link
              key={a.roleId}
              href={`/candidate/vacancies/${a.roleId}`}
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, border: '1px solid #e2e8f0', borderRadius: 10, padding: '12px 14px', textDecoration: 'none', color: 'inherit' }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>{a.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {a.companyName || 'Company'} · matches {a.matched.length} of {a.matched.length + a.missing.length} required skills
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, color: '#b45309', whiteSpace: 'nowrap' }}>
                {a.score}% <ChevronRight size={14} />
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
