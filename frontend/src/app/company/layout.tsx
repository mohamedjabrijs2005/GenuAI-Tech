'use client';

import React, { useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import Topbar from '@/components/Topbar';
import { useAuth } from '@/contexts/AuthContext';

const ADMIN_ROLES = new Set([
  'PLATFORM_ADMIN',
  'SUPER_ADMIN',
  'VERIFICATION_ADMIN',
  'SUPPORT_ADMIN',
  'GENUAI_ADMIN',
]);

const CANDIDATE_ROLES = new Set(['CANDIDATE', 'APPLICANT', 'USER']);

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, company, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = React.useState(false);

  const isOnboarding = pathname?.includes('/onboarding');
  const isVerificationStatus = pathname?.includes('/verification-status');

  const roleUpper = (user?.role || '').toUpperCase();
  const isAdmin = user ? ADMIN_ROLES.has(roleUpper) : false;
  const isCandidate = user ? CANDIDATE_ROLES.has(roleUpper) : false;
  const onboardingSubmitted = isAdmin || isVerificationStatus || company?.onboardingSubmitted === true;

  useEffect(() => {
    if (isLoading) return;

    if (!user) {
      const next = pathname && pathname.startsWith('/company') ? `&next=${encodeURIComponent(pathname)}` : '';
      router.replace(`/login?role=company${next}`);
      return;
    }

    if (isCandidate) {
      router.replace('/candidate');
      return;
    }

    if (!isOnboarding && !onboardingSubmitted) {
      router.replace('/company/onboarding');
    }
  }, [user, isCandidate, isLoading, router, pathname, isOnboarding, onboardingSubmitted]);

  if (isLoading || !user || isCandidate || (!isOnboarding && !onboardingSubmitted)) {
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
            Verifying company session…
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
      {/* Mobile Drawer Backdrop */}
      {isMobileSidebarOpen && (
        <div
          onClick={() => setIsMobileSidebarOpen(false)}
          className="sidebar-backdrop"
          aria-hidden="true"
        />
      )}
      <Sidebar
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />
      <div className="main-content">
        <Topbar onToggleMobileSidebar={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)} />
        <main
          className="dashboard-main-content page-content"
          style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
