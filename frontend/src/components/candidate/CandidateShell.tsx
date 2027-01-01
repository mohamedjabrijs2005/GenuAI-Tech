'use client';

import React, { useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { CandidateSidebar } from './CandidateSidebar';
import { CandidateTopbar } from './CandidateTopbar';
import { useAuth } from '@/contexts/AuthContext';

const ADMIN_ROLES = new Set([
  'PLATFORM_ADMIN',
  'SUPER_ADMIN',
  'VERIFICATION_ADMIN',
  'SUPPORT_ADMIN',
  'GENUAI_ADMIN',
]);

export function CandidateShell({ children }: { children: React.ReactNode }) {
  const { user, isLoading, candidateOnboardingSubmitted } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [isMobileOpen, setIsMobileOpen] = React.useState(false);

  const isOnboarding = pathname?.includes('/onboarding');
  const roleUpper = (user?.role || '').toUpperCase();
  const isCandidate = roleUpper === 'CANDIDATE' || roleUpper === 'APPLICANT' || roleUpper === 'USER';
  const isAdmin = ADMIN_ROLES.has(roleUpper);
  const onboardingDone = candidateOnboardingSubmitted === true;

  useEffect(() => {
    if (isLoading) return;

    if (!user) {
      const next = pathname && pathname.startsWith('/candidate') ? `&next=${encodeURIComponent(pathname)}` : '';
      router.replace(`/login?role=candidate${next}`);
      return;
    }

    if (!isCandidate) {
      router.replace(isAdmin ? '/admin' : '/company');
      return;
    }

    if (!isOnboarding && !onboardingDone) {
      router.replace('/candidate/onboarding');
    }
  }, [user, isCandidate, isAdmin, isLoading, router, pathname, isOnboarding, onboardingDone]);

  if (isLoading || !user || !isCandidate || (!isOnboarding && !onboardingDone)) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#fffdf7',
          fontFamily: 'Inter, system-ui, sans-serif',
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: '50%',
              border: '3px solid #e9e0c9',
              borderTopColor: '#b8860b',
              animation: 'spin 0.8s linear infinite',
              margin: '0 auto 12px',
            }}
          />
          <p style={{ color: '#64748b', fontSize: 13, fontWeight: 600 }}>
            Verifying candidate session…
          </p>
        </div>
      </div>
    );
  }

  if (isOnboarding) {
    return <>{children}</>;
  }

  return (
    <div className="app-layout">
      {isMobileOpen && (
        <div
          onClick={() => setIsMobileOpen(false)}
          className="sidebar-backdrop"
          aria-hidden="true"
        />
      )}
      <CandidateSidebar
        isMobileOpen={isMobileOpen}
        onCloseMobile={() => setIsMobileOpen(false)}
      />
      <div className="main-content">
        <CandidateTopbar onToggleMobileSidebar={() => setIsMobileOpen(!isMobileOpen)} />
        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
