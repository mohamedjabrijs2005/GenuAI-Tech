'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { BellRing } from 'lucide-react';
import api from '@/lib/api';
import { useRealtimeEvent } from '@/contexts/RealtimeContext';

type Alert = {
  vacancy_id: string;
  title: string;
  company_name: string | null;
  score: number;
  created_at: string;
  read_at: string | null;
};

export default function AlertsBell() {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [unread, setUnread] = useState(0);
  const [notifUnread, setNotifUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    api
      .get('/candidate-portal/notifications')
      .then((res) => {
        const list = res.data?.notifications || [];
        setNotifUnread(list.filter((n: { is_read?: boolean }) => !n.is_read).length);
      })
      .catch(() => {});
    api
      .get('/candidate-portal/alert-inbox')
      .then((res) => {
        setAlerts(Array.isArray(res.data?.alerts) ? res.data.alerts : []);
        setUnread(Number(res.data?.unread) || 0);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Live: a new alert arrives over the realtime connection.
  useRealtimeEvent('job_alert', () => load());

  // Close the dropdown when clicking outside it.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const [emailAlerts, setEmailAlerts] = useState(false);
  const toggleEmailAlerts = async () => {
    const next = !emailAlerts;
    setEmailAlerts(next);
    try {
      await api.post('/candidate-portal/alert-preferences', { jobAlertEmail: next });
    } catch {
      setEmailAlerts(!next);
    }
  };

  const markAllRead = async () => {
    setBusy(true);
    try {
      await api.post('/candidate-portal/alert-inbox/read');
      setUnread(0);
      setAlerts((prev) => prev.map((a) => ({ ...a, read_at: a.read_at || new Date().toISOString() })));
    } catch {
      load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={rootRef} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) load();
        }}
        aria-label="Job alerts"
        aria-expanded={open}
        title="Job alerts"
        style={{
          position: 'relative',
          width: 34,
          height: 34,
          borderRadius: 10,
          border: '1px solid #e2e8f0',
          background: '#fff',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
        }}
      >
        <BellRing size={15} style={{ color: '#b45309' }} />
        {unread + notifUnread > 0 && (
          <span
            style={{
              position: 'absolute',
              top: -4,
              right: -4,
              minWidth: 16,
              height: 16,
              padding: '0 4px',
              borderRadius: 999,
              background: '#dc2626',
              color: '#fff',
              fontSize: 10,
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {unread + notifUnread > 9 ? '9+' : unread + notifUnread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Job alerts"
          style={{
            position: 'absolute',
            right: 0,
            top: 42,
            width: 340,
            maxHeight: 420,
            overflowY: 'auto',
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 12,
            boxShadow: '0 10px 30px rgba(15,23,42,0.12)',
            zIndex: 50,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid #f1f5f9' }}>
            <strong style={{ fontSize: 13 }}>Job alerts</strong>
            <button
              type="button"
              onClick={markAllRead}
              disabled={busy || unread === 0}
              style={{ fontSize: 12, fontWeight: 700, color: unread === 0 ? '#94a3b8' : '#1d4ed8', background: 'none', border: 'none', cursor: unread === 0 ? 'default' : 'pointer' }}
            >
              Mark all read
            </button>
          </div>

          {alerts.length === 0 ? (
            <div style={{ padding: 16, fontSize: 12.5, color: '#64748b' }}>
              No alerts yet. You are alerted when a published vacancy matches at least half of your confirmed skills.
            </div>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {alerts.slice(0, 8).map((a) => (
                <li key={`${a.vacancy_id}-${a.created_at}`}>
                  <Link
                    href={`/candidate/vacancies/${a.vacancy_id}`}
                    onClick={() => setOpen(false)}
                    style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '10px 14px', textDecoration: 'none', color: 'inherit', background: a.read_at ? '#fff' : '#f8fafc', borderBottom: '1px solid #f8fafc' }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: a.read_at ? 600 : 800, color: '#0f172a' }}>{a.title}</div>
                      <div style={{ fontSize: 11.5, color: '#64748b' }}>
                        {a.company_name || 'Company'} · {new Date(a.created_at).toLocaleDateString()}
                      </div>
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#b45309', whiteSpace: 'nowrap' }}>{a.score}%</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', fontSize: 12.5, color: '#334155', borderTop: '1px solid #f1f5f9', cursor: 'pointer' }}>
            <input type="checkbox" checked={emailAlerts} onChange={toggleEmailAlerts} />
            Email me new job matches
          </label>
          <Link
            href="/candidate/notifications"
            onClick={() => setOpen(false)}
            style={{ display: 'block', padding: '10px 14px', fontSize: 12.5, fontWeight: 700, color: '#1d4ed8', textDecoration: 'none', borderTop: '1px solid #f1f5f9' }}
          >
            All notifications{notifUnread > 0 ? ` (${notifUnread} new)` : ''} →
          </Link>
        </div>
      )}
    </div>
  );
}
