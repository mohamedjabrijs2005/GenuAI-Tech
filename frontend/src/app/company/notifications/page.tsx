'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Bell, CheckCircle2, AlertTriangle, Users, Calendar,
  Shield, FileCheck, Check, X, ChevronRight, RefreshCw, Info
} from 'lucide-react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { useRealtime, useRealtimeEvent } from '@/contexts/RealtimeContext';

interface Notification {
  id: string;
  type: string;
  title: string;
  message: string;
  read: boolean;
  entity_type?: string;
  entity_id?: string;
  created_at: string;
}

interface NotificationPrefs {
  assessment_invitation: boolean;
  shortlist_update: boolean;
  interview_schedule: boolean;
  new_candidate_interest: boolean;
  vacancy_updates: boolean;
  product_updates: boolean;
}

const PREF_ITEMS: Array<{ key: keyof NotificationPrefs; label: string; desc: string }> = [
  { key: 'new_candidate_interest', label: 'New candidate interest', desc: 'When a candidate targets or applies to one of your vacancies' },
  { key: 'assessment_invitation', label: 'Assessment updates', desc: 'When assessments are assigned or completed' },
  { key: 'shortlist_update', label: 'Shortlist & evidence updates', desc: 'When candidate proof status or appeals change' },
  { key: 'interview_schedule', label: 'Interview scheduled / updated', desc: 'When interviews are created or changed' },
  { key: 'vacancy_updates', label: 'Vacancy verification updates', desc: 'When your vacancy is reviewed, approved, or published' },
  { key: 'product_updates', label: 'Platform announcements', desc: 'Important workflow and feature updates' },
];

const NOTIF_ICON: Record<string, React.ReactNode> = {
  candidate_applied: <Users size={16} style={{ color: '#2563eb' }} />,
  assessment_completed: <CheckCircle2 size={16} style={{ color: '#a16207' }} />,
  integrity_flag: <AlertTriangle size={16} style={{ color: '#b45309' }} />,
  interview_scheduled: <Calendar size={16} style={{ color: '#7c3aed' }} />,
  vacancy_verified: <Shield size={16} style={{ color: '#b8860b' }} />,
  evidence_gap: <FileCheck size={16} style={{ color: '#dc2626' }} />,
};

const NOTIF_BG: Record<string, string> = {
  candidate_applied: 'rgba(37,99,235,0.08)',
  assessment_completed: 'rgba(184, 134, 11, 0.08)',
  integrity_flag: 'rgba(180,83,9,0.1)',
  interview_scheduled: 'rgba(124,58,237,0.08)',
  vacancy_verified: 'rgba(184, 134, 11, 0.1)',
  evidence_gap: 'rgba(220,38,38,0.08)',
};

function getSafeEntityHref(entityType?: string, entityId?: string): string | null {
  if (!entityType) return null;
  const type = entityType.toLowerCase();
  if (type === 'vacancy') return entityId ? `/company/vacancies/${entityId}` : '/company/vacancies';
  if (type === 'application' || type === 'candidate') return entityId ? `/company/candidates/${entityId}` : '/company/candidates';
  if (type === 'interview') return '/company/interviews';
  if (type === 'integrity') return '/company/integrity';
  if (type === 'evidence') return '/company/evidence';
  if (type === 'company') return '/company/verification-status';
  return null;
}

function timeAgo(iso: string) {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function NotificationsPage() {
  const { status: realtimeStatus } = useRealtime();
  const [notifs, setNotifs] = useState<Notification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [savingPref, setSavingPref] = useState<string | null>(null);

  const loadNotifications = useCallback(async (showSpinner = false) => {
    if (showSpinner) setIsLoading(true);
    try {
      const r = await api.get('/reports/notifications');
      if (Array.isArray(r.data?.notifications)) {
        setNotifs(r.data.notifications);
      }
    } catch {
      if (showSpinner) toast.error('Failed to load notifications');
    } finally {
      if (showSpinner) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications(true);
    api.get('/auth/notification-preferences')
      .then((r) => {
        if (r.data?.preferences) setPrefs(r.data.preferences);
      })
      .catch(() => {});
  }, [loadNotifications]);

  // Real-time push updates
  useRealtimeEvent('notification', () => loadNotifications(false));
  useRealtimeEvent('evidence:updated', () => loadNotifications(false));
  useRealtimeEvent('appeal:updated', () => loadNotifications(false));

  const filtered = filter === 'unread' ? notifs.filter((n) => !n.read) : notifs;
  const unreadCount = notifs.filter((n) => !n.read).length;

  const markRead = async (id: string) => {
    setNotifs((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    try {
      await api.patch(`/reports/notifications/${id}/read`);
    } catch {
      loadNotifications(false);
      toast.error('Could not mark notification as read');
    }
  };

  const markAllRead = async () => {
    try {
      await api.post('/reports/notifications/mark-all-read');
      setNotifs((prev) => prev.map((n) => ({ ...n, read: true })));
      toast.success('All notifications marked as read');
    } catch {
      toast.error('Could not mark all notifications as read');
    }
  };

  const dismiss = async (id: string) => {
    const previous = notifs;
    setNotifs((prev) => prev.filter((n) => n.id !== id));
    try {
      await api.delete(`/reports/notifications/${id}`);
    } catch {
      setNotifs(previous);
      toast.error('Could not dismiss notification');
    }
  };

  const togglePref = async (key: keyof NotificationPrefs) => {
    if (!prefs) return;
    const nextVal = !prefs[key];
    setSavingPref(key);
    setPrefs((prev) => (prev ? { ...prev, [key]: nextVal } : prev));
    try {
      const res = await api.put('/auth/notification-preferences', { [key]: nextVal });
      if (res.data?.preferences) setPrefs(res.data.preferences);
      toast.success('Notification preference saved');
    } catch {
      setPrefs((prev) => (prev ? { ...prev, [key]: !nextVal } : prev));
      toast.error('Failed to save preference');
    } finally {
      setSavingPref(null);
    }
  };

  return (
    <div>
      {/* Header */}
      <div className="page-header">
        <div className="breadcrumbs">
          <span>Platform</span>
          <span className="breadcrumb-sep">/</span>
          <span className="breadcrumb-current">Notifications</span>
        </div>
        <div className="page-header-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <h1 className="page-title">Notifications</h1>
              {unreadCount > 0 && (
                <span style={{ background: 'var(--danger)', color: '#fff', fontSize: 12, fontWeight: 800, padding: '2px 8px', borderRadius: 20, minWidth: 24, textAlign: 'center' }}>
                  {unreadCount}
                </span>
              )}
              <span style={{
                fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 99,
                background: realtimeStatus === 'connected' ? '#fffbeb' : '#f1f5f9',
                color: realtimeStatus === 'connected' ? '#a16207' : '#b45309',
              }}>
                {realtimeStatus === 'connected' ? 'Live' : realtimeStatus === 'offline' ? 'Offline' : 'Syncing…'}
              </span>
            </div>
            <p className="page-subtitle">Updates on candidates, assessments, verification appeals, and platform events.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => loadNotifications(true)} className="btn btn-secondary btn-sm" disabled={isLoading}>
              <RefreshCw size={14} /> Refresh
            </button>
            <button onClick={markAllRead} className="btn btn-secondary btn-sm" disabled={unreadCount === 0}>
              <Check size={14} /> Mark all read
            </button>
          </div>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-2 mb-4">
        {(['all', 'unread'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`btn btn-sm ${filter === f ? 'btn-gold' : 'btn-secondary'}`}
            style={{ textTransform: 'capitalize' }}
          >
            {f === 'all' ? `All (${notifs.length})` : `Unread (${unreadCount})`}
          </button>
        ))}
      </div>

      {isLoading && (
        <div className="card" style={{ padding: 36, textAlign: 'center', color: 'var(--text-muted)' }}>
          <div className="spinner" style={{ margin: '0 auto 10px' }} />
          Loading notifications…
        </div>
      )}

      {/* Notification List */}
      {!isLoading && filtered.length === 0 && (
        <div className="card">
          <div className="empty-state">
            <div className="empty-icon"><Bell size={22} /></div>
            <div className="empty-title">No {filter === 'unread' ? 'unread ' : ''}notifications</div>
            <div className="empty-desc">You&apos;re all caught up. New updates arrive automatically.</div>
          </div>
        </div>
      )}

      {!isLoading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {filtered.map((notif) => {
            const href = getSafeEntityHref(notif.entity_type, notif.entity_id);
            return (
              <div
                key={notif.id}
                className="card flex-mobile-col"
                style={{
                  padding: '14px 18px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 14,
                  border: notif.read ? '1px solid var(--border)' : '1px solid rgba(30,58,138,0.3)',
                  background: notif.read ? 'var(--white)' : 'var(--surface-container-low)',
                  transition: 'all 0.2s',
                }}
              >
                <div style={{
                  width: 38, height: 38, borderRadius: 10, flexShrink: 0,
                  background: NOTIF_BG[notif.type] || 'var(--surface-container)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  {NOTIF_ICON[notif.type] || <Info size={16} />}
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                    <div style={{ fontWeight: notif.read ? 600 : 800, fontSize: 13.5, color: 'var(--text-primary)' }}>
                      {notif.title}
                    </div>
                    {!notif.read && (
                      <div style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--brand-light)', flexShrink: 0 }} />
                    )}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{notif.message}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, fontWeight: 500 }}>
                    {timeAgo(notif.created_at)}
                  </div>
                </div>

                <div className="flex items-center gap-2" style={{ flexShrink: 0 }}>
                  {href && (
                    <Link
                      href={href}
                      className="btn btn-secondary btn-sm"
                      onClick={() => { if (!notif.read) markRead(notif.id); }}
                    >
                      View <ChevronRight size={13} />
                    </Link>
                  )}
                  {!notif.read && (
                    <button onClick={() => markRead(notif.id)} className="btn btn-ghost btn-sm btn-icon" title="Mark as read">
                      <Check size={14} />
                    </button>
                  )}
                  <button onClick={() => dismiss(notif.id)} className="btn btn-ghost btn-sm btn-icon" title="Dismiss">
                    <X size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Real Persisted Preferences Card */}
      <div className="card" style={{ marginTop: 24, padding: 20 }}>
        <div className="card-header" style={{ marginBottom: 16 }}>
          <div className="card-title">Notification Preferences</div>
        </div>
        {!prefs ? (
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Preferences will appear once connected to your account.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {PREF_ITEMS.map((item) => {
              const enabled = Boolean(prefs[item.key]);
              return (
                <div
                  key={item.key}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    flexWrap: 'wrap', gap: 10, padding: '10px 14px', borderRadius: 8,
                    background: 'var(--surface-container-low)', border: '1px solid var(--border)',
                  }}
                >
                  <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{item.label}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{item.desc}</div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={item.label}
                    disabled={savingPref === item.key}
                    onClick={() => togglePref(item.key)}
                    style={{
                      position: 'relative',
                      width: 42,
                      height: 24,
                      borderRadius: 12,
                      border: 'none',
                      padding: 0,
                      background: enabled ? 'var(--gold-primary, #b8860b)' : '#cbd5e1',
                      cursor: savingPref === item.key ? 'wait' : 'pointer',
                      transition: 'background 0.2s',
                      flexShrink: 0,
                    }}
                  >
                    <span
                      style={{
                        position: 'absolute',
                        top: 3,
                        left: enabled ? 21 : 3,
                        width: 18,
                        height: 18,
                        borderRadius: '50%',
                        background: '#ffffff',
                        boxShadow: '0 1px 2px rgba(0,0,0,0.2)',
                        transition: 'left 0.2s',
                      }}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
