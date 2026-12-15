'use client';

import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { ShieldCheck, Menu } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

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
  const { company } = useAuth();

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
        {/* Connected Sync Indicator */}
        <div
          className="flex items-center gap-1.5"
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
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#10b981', display: 'inline-block' }} />
          <span className="topbar-hide-mobile" style={{ color: '#059669', fontWeight: 700 }}>Connected</span>
        </div>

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
