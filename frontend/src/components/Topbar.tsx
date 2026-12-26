'use client';

import { useState, useEffect, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { ShieldCheck, Menu, Bell } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useRealtime, useRealtimeEvent } from '@/contexts/RealtimeContext';
import api from '@/lib/api';

const BREADCRUMB_MAP: Record<string, string> = {
  '/company': 'Dashboard Overview',
  '/company/company-profile': 'Company Profile',
  '/company/vacancies': 'Vacancies & Roles',
  '/company/vacancies/builder': 'Create Vacancy',
  '/company/readiness': 'Role Readiness Funnel',
  '/company/requirements': 'Role Requirements',
  '/company/assessments': 'Assessment Groups & Results',
  '/company/candidates': 'Candidates Pipeline',
  '/company/evidence': 'Evidence & Coverage',
  '/company/evidence/coverage': 'Evidence Coverage Matrix',
  '/company/interviews': 'Interviews',
  '/company/integrity': 'Integrity Review',
  '/company/intelligence': 'Recruiter Intelligence',
  '/company/intelligence/review': 'Assessment Review',
  '/company/intelligence/role-intelligence': 'Cross-Company Role Intelligence',
  '/company/reports': 'Intelligence Reports',
  '/company/notifications': 'Live Notifications',
  '/company/agreement': 'Company Agreement',
  '/company/settings': 'Settings & Preferences',
  '/company/audit': 'Audit Log',
  '/company/departments': 'Departments',
  '/company/blueprints': 'Role Blueprints',
  '/company/onboarding': 'Company Onboarding',
  '/company/subscription': 'Subscription Plans',
  '/company/verification-status': 'Verification Status',
};

interface TopbarProps {
  onToggleMobileSidebar?: () => void;
}

export default function Topbar({ onToggleMobileSidebar }: TopbarProps) {
  const pathname = usePathname();
  const { company, user } = useAuth();
  const { status: realtimeStatus } = useRealtime();
  const [unreadCount, setUnreadCount] = useState(0);

  const loadUnread = useCallback(() => {
    if (!user?.id) return;
    api.get('/reports/notifications')
      .then((res) => {
        if (typeof res.data?.unreadCount === 'number') {
          setUnreadCount(res.data.unreadCount);
        } else {
          const list = Array.isArray(res.data?.notifications) ? res.data.notifications : [];
          setUnreadCount(list.filter((n: { read?: boolean }) => !n.read).length);
        }
      })
      .catch(() => {});
  }, [user?.id]);

  useEffect(() => {
    loadUnread();
  }, [loadUnread, pathname]);

  useRealtimeEvent('notification', () => loadUnread());

  const mappedTitle = BREADCRUMB_MAP[pathname];
  const candidateDetailMatch = pathname.match(/^\/company\/candidates\/(c\d+|[\w-]+)$/);
  const vacancyShortlistMatch = pathname.match(/^\/company\/vacancies\/[^/]+\/shortlist$/);
  const vacancyReadinessMatch = pathname.match(/^\/company\/vacancies\/[^/]+\/readiness$/);
  const vacancyCandidateMatch = pathname.match(/^\/company\/vacancies\/[^/]+\/candidates\/[^/]+$/);
  const vacancyDetailMatch = !mappedTitle && pathname.match(/^\/company\/vacancies\/([\w-]+)$/);

  const title = mappedTitle
    ? mappedTitle
    : candidateDetailMatch
    ? 'Candidate Detail'
    : vacancyShortlistMatch
    ? 'Ranked Shortlist'
    : vacancyReadinessMatch
    ? 'Vacancy Readiness'
    : vacancyCandidateMatch
    ? 'Candidate Review'
    : vacancyDetailMatch
    ? 'Vacancy Details'
    : 'Dashboard';

  const rawStatus = (company?.verificationStatus || '').toUpperCase();
  const isVerified = rawStatus === 'VERIFIED' || rawStatus === 'APPROVED';

  return (
    <header className="topbar">
      {/* Title & Mobile Toggle (Left) */}
      <div className="flex items-center gap-2.5 min-w-0" style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
        {onToggleMobileSidebar && (
          <button
            onClick={onToggleMobileSidebar}
            className="topbar-mobile-btn"
            aria-label="Toggle navigation menu"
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

      {/* Utilities (Right) */}
      <div className="flex items-center gap-2" style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
        {/* Live SSE Connection Indicator */}
        {(() => {
          const isLive = realtimeStatus === 'connected';
          const isReconnecting = realtimeStatus === 'connecting' || realtimeStatus === 'reconnecting';
          const dotColor = isLive ? '#10b981' : isReconnecting ? '#f59e0b' : '#94a3b8';
          const textColor = isLive ? '#059669' : isReconnecting ? '#b45309' : '#64748b';
          const label = isLive ? 'Live' : isReconnecting ? 'Syncing…' : 'Offline';
          return (
            <div
              className="flex items-center gap-1.5"
              title={`Real-time updates: ${label}`}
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
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: dotColor, display: 'inline-block' }} />
              <span className="topbar-hide-mobile" style={{ color: textColor, fontWeight: 700 }}>{label}</span>
            </div>
          );
        })()}

        {/* Notifications Bell with live unread counter */}
        <Link
          href="/company/notifications"
          aria-label="Notifications"
          title="Notifications"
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
        >
          <Bell size={15} />
          {unreadCount > 0 && (
            <span
              style={{
                position: 'absolute',
                top: -2,
                right: -2,
                minWidth: 16,
                height: 16,
                padding: '0 4px',
                borderRadius: '99px',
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
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </Link>

        {/* Company Verification Status Pill */}
        {(() => {
          if (isVerified) {
            return (
              <span className="topbar-compact-mobile" style={{
                fontSize: 11, padding: '4px 10px', whiteSpace: 'nowrap', flexShrink: 0,
                display: 'inline-flex', alignItems: 'center', gap: 5, borderRadius: 999,
                background: 'rgba(5, 150, 105, 0.1)', color: '#059669', border: '1px solid rgba(5, 150, 105, 0.25)',
                fontWeight: 700,
              }}>
                <ShieldCheck size={13} style={{ color: '#059669' }} />
                Approved
              </span>
            );
          }
          if (rawStatus === 'UNDER_REVIEW') {
            return (
              <span className="topbar-compact-mobile" style={{
                fontSize: 11, padding: '4px 10px', whiteSpace: 'nowrap', flexShrink: 0,
                display: 'inline-flex', alignItems: 'center', gap: 5, borderRadius: 999,
                background: 'rgba(37, 99, 235, 0.1)', color: '#2563eb', border: '1px solid rgba(37, 99, 235, 0.25)',
                fontWeight: 700,
              }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#2563eb' }} />
                Under Review
              </span>
            );
          }
          if (rawStatus === 'ADDITIONAL_INFORMATION_REQUIRED' || rawStatus === 'CHANGES_REQUESTED') {
            return (
              <span className="topbar-compact-mobile" style={{
                fontSize: 11, padding: '4px 10px', whiteSpace: 'nowrap', flexShrink: 0,
                display: 'inline-flex', alignItems: 'center', gap: 5, borderRadius: 999,
                background: 'rgba(217, 119, 6, 0.1)', color: '#d97706', border: '1px solid rgba(217, 119, 6, 0.25)',
                fontWeight: 700,
              }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#d97706' }} />
                Action Required
              </span>
            );
          }
          if (rawStatus === 'REJECTED' || rawStatus === 'SUSPENDED') {
            return (
              <span className="topbar-compact-mobile" style={{
                fontSize: 11, padding: '4px 10px', whiteSpace: 'nowrap', flexShrink: 0,
                display: 'inline-flex', alignItems: 'center', gap: 5, borderRadius: 999,
                background: 'rgba(239, 68, 68, 0.1)', color: '#dc2626', border: '1px solid rgba(239, 68, 68, 0.25)',
                fontWeight: 700,
              }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#dc2626' }} />
                {rawStatus === 'SUSPENDED' ? 'Suspended' : 'Rejected'}
              </span>
            );
          }
          return (
            <span className="topbar-compact-mobile" style={{
              fontSize: 11, padding: '4px 10px', whiteSpace: 'nowrap', flexShrink: 0,
              display: 'inline-flex', alignItems: 'center', gap: 5, borderRadius: 999,
              background: 'rgba(217, 119, 6, 0.1)', color: '#d97706', border: '1px solid rgba(217, 119, 6, 0.25)',
              fontWeight: 700,
            }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#d97706' }} />
              Pending
            </span>
          );
        })()}
      </div>
    </header>
  );
}
