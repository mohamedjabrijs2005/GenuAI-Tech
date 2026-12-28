'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { ShieldCheck, Bell, CheckCircle2, Menu } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useRealtime, useRealtimeEvent } from '@/contexts/RealtimeContext';
import api from '@/lib/api';
import AlertsBell from '@/components/candidate/AlertsBell';

const BREADCRUMB_MAP: Record<string, string> = {
  '/candidate': 'Candidate Overview',
  '/candidate/profile': 'Global Candidate Profile',
  '/candidate/vacancies': 'Explore Published Vacancies',
  '/candidate/target': 'My Career Targets',
  '/candidate/targets': 'My Career Targets',
  '/candidate/activity': 'Candidate Activity Trail',
  '/candidate/evidence': 'Evidence Locker',
  '/candidate/learn': 'Learning Center',
  '/candidate/practice': 'Practice Center',
  '/candidate/notifications': 'Notifications',
  '/candidate/onboarding': 'Candidate Onboarding',
  '/candidate/privacy': 'Privacy & Data Separation',
  '/candidate/accessibility': 'Accessibility & Accommodations',
  '/candidate/settings': 'Account Settings',
  '/candidate/subscription': 'Subscription Plans',
};

interface CandidateTopbarProps {
  onToggleMobileSidebar?: () => void;
}

export function CandidateTopbar({ onToggleMobileSidebar }: CandidateTopbarProps) {
  const pathname = usePathname();
  const { user } = useAuth();
  const { status: realtimeStatus, lastEventAt } = useRealtime();
  const [profileCompletion, setProfileCompletion] = useState<number | null>(null);
  const [unreadNotifsCount, setUnreadNotifsCount] = useState<number>(0);

  // Dynamic route titles
  let title = BREADCRUMB_MAP[pathname];
  if (!title) {
    if (pathname.includes('/requirements')) title = 'Requirement Workspace';
    else if (pathname.includes('/learn')) title = 'Target-Based Learning';
    else if (pathname.includes('/practice')) title = 'Interactive Practice';
    else if (pathname.includes('/assessment')) title = 'Official Assessment';
    else if (pathname.includes('/evidence')) title = 'Evidence Locker';
    else if (pathname.includes('/coverage')) title = 'Coverage & Gaps Dashboard';
    else if (pathname.includes('/interview')) title = 'Interview Workspace';
    else if (pathname.match(/^\/candidate\/targets\/[^/]+$/)) title = 'Target Workspace';
    else if (pathname.match(/^\/candidate\/vacancies\/[^/]+$/)) title = 'Vacancy Transparency';
    else title = 'Candidate Workspace';
  }

  const loadNotifs = useCallback(() => {
    if (!user?.id) return;
    api
      .get('/candidate-portal/notifications')
      .then((res) => {
        const list = res.data?.notifications || [];
        setUnreadNotifsCount(list.filter((n: { is_read?: boolean }) => !n.is_read).length);
      })
      .catch(() => {});
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    const onChange = () => {
      api
        .get('/candidate-portal/profile')
        .then((res) => {
          if (res.data?.completion?.percentage !== undefined) setProfileCompletion(res.data.completion.percentage);
        })
        .catch(() => {});
    };
    window.addEventListener('genuai:profile-changed', onChange);
    return () => window.removeEventListener('genuai:profile-changed', onChange);
  }, [user?.id]);

  useEffect(() => {
    let isMounted = true;
    if (!user?.id) return;
    api
      .get('/candidate-portal/profile')
      .then((res) => {
        if (!isMounted) return;
        if (res.data?.completion?.percentage !== undefined) {
          setProfileCompletion(res.data.completion.percentage);
        }
      })
      .catch(() => {});

    loadNotifs();

    return () => {
      isMounted = false;
    };
  }, [pathname, user?.id, loadNotifs]);

  useRealtimeEvent('notification', () => loadNotifs());
  useRealtimeEvent('evidence:updated', () => loadNotifs());

  const syncTime = lastEventAt
    ? new Date(lastEventAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '';

  return (
    <header className="topbar">
      {/* Left: page title & hamburger button */}
      <div className="flex items-center gap-2.5 min-w-0" style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
        {onToggleMobileSidebar && (
          <button
            onClick={onToggleMobileSidebar}
            className="topbar-mobile-btn"
            aria-label="Toggle candidate navigation"
            style={{
              padding: '6px',
              borderRadius: '6px',
              border: '1px solid var(--border)',
              background: '#f8fafc',
              color: 'var(--text-primary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Menu size={18} />
          </button>
        )}
        <h2
          style={{
            fontWeight: 800,
            fontSize: 16,
            color: 'var(--text-primary)',
            letterSpacing: '-0.3px',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            margin: 0,
          }}
        >
          {title}
        </h2>
      </div>

      {/* Right: status & profile actions */}
      <div className="flex items-center gap-2" style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
        {/* Live SSE Connection State */}
        {(() => {
          const isLive = realtimeStatus === 'connected';
          const isReconnecting = realtimeStatus === 'connecting' || realtimeStatus === 'reconnecting';
          const dotColor = isLive ? '#10b981' : isReconnecting ? '#f59e0b' : '#94a3b8';
          const textColor = isLive ? '#059669' : isReconnecting ? '#b45309' : '#64748b';
          const label = isLive ? 'Live' : isReconnecting ? 'Syncing…' : 'Offline';
          return (
            <div
              className="flex items-center gap-1.5"
              title={`Real-time stream: ${label}`}
              style={{
                background: '#f8fafc',
                border: '1px solid var(--border)',
                borderRadius: '99px',
                padding: '4px 10px',
                fontSize: '11px',
                fontWeight: 600,
                color: 'var(--text-secondary)',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              <span className="badge-dot" style={{ background: dotColor, width: 6, height: 6 }} />
              <span style={{ color: textColor, fontWeight: 700 }}>{label}</span>
              {syncTime && (
                <>
                  <span className="topbar-hide-mobile" style={{ opacity: 0.4 }}>·</span>
                  <span className="topbar-hide-mobile" style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', fontSize: 10.5 }}>
                    Event: {syncTime}
                  </span>
                </>
              )}
            </div>
          );
        })()}

        {/* Profile completion pill */}
        {profileCompletion !== null && (
          <Link
            href="/candidate/profile"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              background: 'rgba(212, 175, 55, 0.1)',
              border: '1px solid rgba(212, 175, 55, 0.3)',
              borderRadius: '99px',
              padding: '4px 10px',
              fontSize: '11px',
              fontWeight: 700,
              color: '#854d0e',
              textDecoration: 'none',
              flexShrink: 0,
            }}
            title="View Profile Completion Checklist"
          >
            <CheckCircle2 size={13} style={{ color: '#d4af37' }} />
            <span>Profile: {profileCompletion}%</span>
          </Link>
        )}

        <AlertsBell />

        {/* Notifications Icon Button */}
        <Link
          href="/candidate/notifications"
          style={{
            position: 'relative',
            width: 32,
            height: 32,
            borderRadius: '50%',
            background: '#ffffff',
            border: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#475569',
            textDecoration: 'none',
            flexShrink: 0,
          }}
          title="Candidate Notifications"
          aria-label="Notifications"
        >
          <Bell size={15} />
          {unreadNotifsCount > 0 && (
            <span
              style={{
                position: 'absolute',
                top: -2,
                right: -2,
                width: 16,
                height: 16,
                borderRadius: '50%',
                background: '#ef4444',
                color: '#fff',
                fontSize: 9.5,
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '2px solid #ffffff',
              }}
            >
              {unreadNotifsCount}
            </span>
          )}
        </Link>

        {/* Candidate role badge */}
        <span
          className="badge badge-green topbar-hide-mobile"
          style={{ fontSize: 11, padding: '4px 10px', whiteSpace: 'nowrap', flexShrink: 0 }}
        >
          <ShieldCheck size={13} style={{ color: 'var(--success)' }} />
          Candidate Workspace
        </span>
      </div>
    </header>
  );
}
