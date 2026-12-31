'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Bell, Send, RefreshCw, AlertCircle, Building2, ShieldAlert, FileCheck2, Mail } from 'lucide-react';
import toast from 'react-hot-toast';
import { PageHeader } from '@/components/PageHeader';
import api from '@/lib/api';

interface NotificationsSummary {
  queues: {
    pendingCompanies: number;
    pendingPrivacyRequests: number;
    openAppeals: number;
    emailQueue: {
      pending: number;
      sent: number;
      failed: number;
    };
  };
  recentNotifications: Array<{
    id: string;
    type: string;
    title: string;
    message: string;
    created_at: string;
  }>;
}

export default function AdminNotificationsPage() {
  const [data, setData] = useState<NotificationsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [audience, setAudience] = useState<'COMPANIES' | 'CANDIDATES' | 'ALL'>('COMPANIES');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/admin/notifications/summary');
      setData(res.data);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Could not load notifications summary.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleBroadcast(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    setSending(true);
    try {
      const res = await api.post('/admin/notifications/broadcast', {
        audience,
        title: title.trim(),
        message: message.trim(),
      });
      toast.success(`Announcement delivered (${res.data?.deliveredCount ?? 0} recipients).`);
      setTitle('');
      setMessage('');
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not send announcement.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <PageHeader
        title="Notifications & Broadcasts"
        subtitle="Monitor live governance queues, email worker health, and send in-app platform announcements."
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
          Loading notification center…
        </div>
      )}

      {data && (
        <>
          <div className="grid-4">
            <Link href="/admin/verification/companies" className="card" style={{ borderTop: '3px solid #b8860b', padding: '18px 20px', textDecoration: 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Companies Pending</span>
                <Building2 size={16} color="#b8860b" />
              </div>
              <div style={{ fontSize: 28, fontWeight: 800, color: '#1c1917', marginTop: 8, fontVariantNumeric: 'tabular-nums' }}>{data.queues.pendingCompanies}</div>
              <div style={{ fontSize: 12, color: '#78716c', marginTop: 4 }}>Open verification queue →</div>
            </Link>

            <Link href="/admin/disputes" className="card" style={{ borderTop: '3px solid #d4af37', padding: '18px 20px', textDecoration: 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Open Appeals</span>
                <FileCheck2 size={16} color="#b8860b" />
              </div>
              <div style={{ fontSize: 28, fontWeight: 800, color: '#1c1917', marginTop: 8, fontVariantNumeric: 'tabular-nums' }}>{data.queues.openAppeals}</div>
              <div style={{ fontSize: 12, color: '#78716c', marginTop: 4 }}>Open appeals queue →</div>
            </Link>

            <Link href="/admin/moderation" className="card" style={{ borderTop: '3px solid #b8860b', padding: '18px 20px', textDecoration: 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Privacy Requests</span>
                <ShieldAlert size={16} color="#b8860b" />
              </div>
              <div style={{ fontSize: 28, fontWeight: 800, color: '#1c1917', marginTop: 8, fontVariantNumeric: 'tabular-nums' }}>{data.queues.pendingPrivacyRequests}</div>
              <div style={{ fontSize: 12, color: '#78716c', marginTop: 4 }}>Review requests →</div>
            </Link>

            <div className="card" style={{ borderTop: '3px solid #d4af37', padding: '18px 20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Email Jobs</span>
                <Mail size={16} color="#b8860b" />
              </div>
              <div style={{ fontSize: 28, fontWeight: 800, color: '#1c1917', marginTop: 8, fontVariantNumeric: 'tabular-nums' }}>{data.queues.emailQueue.pending}</div>
              <div style={{ fontSize: 12, color: '#78716c', marginTop: 4 }}>
                {data.queues.emailQueue.sent} sent · {data.queues.emailQueue.failed} failed
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div>
                  <h2 className="card-title">Send Platform Announcement</h2>
                  <p className="card-subtitle">Creates in-app notifications for active users and records an audit trail</p>
                </div>
                <Send size={18} color="#b8860b" />
              </div>
              <form onSubmit={handleBroadcast} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <label className="form-label">Audience</label>
                  <select
                    value={audience}
                    onChange={(e) => setAudience(e.target.value as 'COMPANIES' | 'CANDIDATES' | 'ALL')}
                    className="form-select"
                  >
                    <option value="COMPANIES">Companies (active members)</option>
                    <option value="CANDIDATES">Candidates</option>
                    <option value="ALL">All Users (Companies &amp; Candidates)</option>
                  </select>
                </div>
                <div>
                  <label className="form-label">Title</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Scheduled maintenance window"
                    className="form-input"
                    maxLength={140}
                    required
                  />
                </div>
                <div>
                  <label className="form-label">Message</label>
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Write a clear, concise update for users..."
                    className="form-textarea"
                    maxLength={1000}
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={sending || !title.trim() || !message.trim()}
                  className="btn btn-gold"
                  style={{ width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 2 }}
                >
                  <Send size={14} /> {sending ? 'Sending…' : 'Send Announcement'}
                </button>
              </form>
            </div>

            <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div>
                  <h2 className="card-title">Recent Platform Notifications</h2>
                  <p className="card-subtitle">Latest 20 notifications dispatched to company workspaces</p>
                </div>
                <Bell size={18} color="#b8860b" />
              </div>
              {data.recentNotifications.length === 0 ? (
                <div className="empty-state" style={{ padding: '32px 20px' }}>
                  <div className="empty-title">No notifications sent yet</div>
                  <div className="empty-desc">Use the announcement form to send your first update.</div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 380, overflowY: 'auto' }}>
                  {data.recentNotifications.map((n) => (
                    <div key={n.id} style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid #e9e0c9', background: '#fffdf7' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: '#1c1917' }}>{n.title}</span>
                        <span className="badge badge-gold">{n.type}</span>
                      </div>
                      <p style={{ fontSize: 12.5, color: '#44403c', marginTop: 5, lineHeight: 1.45 }}>{n.message}</p>
                      <div style={{ fontSize: 11, color: '#78716c', marginTop: 5 }}>{new Date(n.created_at).toLocaleString()}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
