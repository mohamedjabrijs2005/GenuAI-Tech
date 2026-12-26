'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/PageHeader';
import {
  Bell,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import api from '@/lib/api';
import { useRealtime, useRealtimeEvent } from '@/contexts/RealtimeContext';

export default function CandidateNotificationsPage() {
  const { status: realtimeStatus } = useRealtime();
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchNotifications = useCallback((showSpinner = false) => {
    if (showSpinner) setLoading(true);
    api
      .get('/candidate-portal/notifications')
      .then((res) => {
        setNotifications(res.data?.notifications || []);
      })
      .catch((err) => {
        console.error('Failed to load notifications:', err);
      })
      .finally(() => {
        if (showSpinner) setLoading(false);
      });
  }, []);

  useEffect(() => {
    fetchNotifications(true);
  }, [fetchNotifications]);

  useRealtimeEvent('notification', () => fetchNotifications(false));
  useRealtimeEvent('evidence:updated', () => fetchNotifications(false));
  useRealtimeEvent('appeal:updated', () => fetchNotifications(false));

  const handleMarkAsRead = async (id: string) => {
    try {
      await api.patch(`/candidate-portal/notifications/${id}/read`);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      );
    } catch (_) { }
  };

  const handleMarkAllAsRead = async () => {
    try {
      await api.post('/candidate-portal/notifications/mark-all-read');
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch (_) { }
  };

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '50vh' }}>
        <div style={{ textAlign: 'center' }}>
          <div className="spinner" style={{ margin: '0 auto 12px' }} />
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Loading Notifications...</div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 860, margin: '0 auto' }}>
      {/* Header */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: 12,
          padding: '24px 28px',
          border: '1px solid var(--border)',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
        }}
      >
        <PageHeader
          style={{ marginBottom: 0 }}
          badge={
            <span
              style={{
                padding: '3px 10px',
                borderRadius: 99,
                background: realtimeStatus === 'connected' ? '#ecfdf5' : '#fef3c7',
                border: realtimeStatus === 'connected' ? '1px solid #a7f3d0' : '1px solid #fde68a',
                fontSize: 11,
                fontWeight: 700,
                color: realtimeStatus === 'connected' ? '#059669' : '#b45309',
                textTransform: 'uppercase',
              }}
            >
              {realtimeStatus === 'connected' ? 'Live Notification Stream' : 'Notification Stream'}
            </span>
          }
          title="Notifications"
          action={
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                onClick={() => fetchNotifications(true)}
                className="btn btn-secondary"
                style={{ fontSize: 12, padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 5 }}
              >
                <RefreshCw size={12} /> Refresh
              </button>
              {unreadCount > 0 && (
                <button
                  onClick={handleMarkAllAsRead}
                  className="btn btn-secondary"
                  style={{ fontSize: 12, padding: '6px 14px' }}
                >
                  Mark All Read ({unreadCount})
                </button>
              )}
            </div>
          }
        />
      </div>

      {/* Notifications List */}
      <div className="card" style={{ padding: '24px' }}>
        <h2 style={{ fontSize: 16, fontWeight: 800, margin: '0 0 16px', color: 'var(--text-primary)' }}>
          System & Milestone Updates
        </h2>

        {notifications.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {notifications.map((n) => (
              <div
                key={n.id}
                style={{
                  padding: '16px 18px',
                  borderRadius: 8,
                  background: n.is_read ? '#fafaf9' : '#fffdf7',
                  border: n.is_read ? '1px solid var(--border)' : '1px solid rgba(212, 175, 55, 0.4)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 14,
                }}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    {!n.is_read && (
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: '#d4af37',
                          display: 'inline-block',
                        }}
                      />
                    )}
                    <h3 style={{ fontSize: 14, fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                      {n.title}
                    </h3>
                  </div>

                  <p style={{ fontSize: 13, color: '#475569', margin: '0 0 8px', lineHeight: 1.5 }}>
                    {n.message}
                  </p>

                  <div style={{ fontSize: 11, color: '#94a3b8' }}>
                    {new Date(n.created_at).toLocaleString()}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                  {n.link && (
                    <Link
                      href={n.link}
                      onClick={() => handleMarkAsRead(n.id)}
                      className="btn btn-primary"
                      style={{ fontSize: 11.5, padding: '4px 10px', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 4 }}
                    >
                      <span>View</span>
                      <ArrowRight size={12} />
                    </Link>
                  )}
                  {!n.is_read && (
                    <button
                      onClick={() => handleMarkAsRead(n.id)}
                      style={{ background: 'none', border: 'none', color: '#64748b', fontSize: 11, cursor: 'pointer' }}
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: '36px 20px', color: '#94a3b8' }}>
            <Bell size={32} style={{ margin: '0 auto 10px', color: '#cbd5e1' }} />
            <div style={{ fontSize: 14, fontWeight: 700, color: '#1e293b' }}>No Notifications</div>
            <p style={{ fontSize: 12.5, color: '#64748b', margin: '4px 0 0' }}>
              Target milestones and recruiter updates will appear here.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
