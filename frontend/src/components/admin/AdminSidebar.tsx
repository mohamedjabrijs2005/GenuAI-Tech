'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Building2,
  Briefcase,
  ClipboardList,
  Users,
  Gavel,
  ShieldCheck,
  ScrollText,
  Settings,
  ChevronRight,
  LogOut,
  X,
} from 'lucide-react';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/lib/api';

interface NavItem {
  label: string;
  href: string;
  icon: any;
  badge?: string | number;
  badgeColor?: 'danger' | 'warning' | 'gold' | 'neutral';
}

interface NavSection {
  title: string;
  items: NavItem[];
}

export function AdminSidebar({ isMobileOpen = false, onCloseMobile }: { isMobileOpen?: boolean; onCloseMobile?: () => void }) {
  const pathname = usePathname();
  const { adminUser } = useAdminAuth();
  const { logout } = useAuth();

  const [counts, setCounts] = useState({
    pendingCompanies: 0,
    pendingVacancies: 0,
  });

  useEffect(() => {
    let isMounted = true;
    api.get('/admin/overview')
      .then((res) => {
        if (!isMounted) return;
        const metrics = res.data?.metrics || {};
        setCounts({
          pendingCompanies: metrics.pendingCompanyVerifications || 0,
          pendingVacancies: metrics.vacanciesPendingReview || 0,
        });
      })
      .catch(() => {});

    return () => { isMounted = false; };
  }, [pathname]);

  const NAV_SECTIONS: NavSection[] = [
    {
      title: 'OVERVIEW',
      items: [
        { label: 'Overview', href: '/admin', icon: LayoutDashboard },
      ],
    },
    {
      title: 'VERIFICATION',
      items: [
        {
          label: 'Companies',
          href: '/admin/verification/companies',
          icon: Building2,
          badge: counts.pendingCompanies > 0 ? counts.pendingCompanies : undefined,
          badgeColor: 'gold',
        },
        {
          label: 'Vacancies',
          href: '/admin/verification/vacancies',
          icon: Briefcase,
          badge: counts.pendingVacancies > 0 ? counts.pendingVacancies : undefined,
          badgeColor: 'warning',
        },
        {
          label: 'Assessments',
          href: '/admin/verification/assessments',
          icon: ClipboardList,
        },
],
    },
    {
      title: 'OPERATIONS',
      items: [
        { label: 'Users', href: '/admin/users', icon: Users },
        { label: 'Integrity Review', href: '/admin/integrity', icon: ShieldCheck },
        { label: 'Duplicate Accounts', href: '/admin/duplicates', icon: Users },
      ],
    },
    {
      title: 'AUDIT & SECURITY',
      items: [
        { label: 'Audit Trail', href: '/admin/audit', icon: ScrollText },
        { label: 'Consent Records', href: '/admin/consent', icon: ShieldCheck },
      ],
    },
  ];

  const isActive = (href: string) => {
    if (href === '/admin') return pathname === '/admin';
    return pathname === href || pathname.startsWith(href + '/');
  };

  const getBadgeStyle = (color?: string) => {
    switch (color) {
      case 'danger':  return { bg: '#fee2e2', text: '#991b1b', border: '#fecaca' };
      case 'warning': return { bg: '#f1f5f9', text: '#92400e', border: '#e2e8f0' };
      case 'gold':    return { bg: 'rgba(184, 134, 11, 0.15)', text: '#334155', border: 'rgba(184, 134, 11, 0.4)' };
      default:        return { bg: '#f1f5f9', text: '#475569', border: '#e2e8f0' };
    }
  };

  return (
    <aside
      className={`admin-sidebar ${isMobileOpen ? 'open' : ''}`}
      style={{
        width: '270px',
        background: '#ffffff',
        borderRight: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        position: 'fixed',
        top: 0,
        left: 0,
        bottom: 0,
        height: '100vh',
        zIndex: 110,
        boxShadow: '1px 0 3px rgba(15, 23, 42, 0.03)',
      }}
    >
      {/* Brand Header — matches Company Dashboard (text-only, no logo box) */}
      <div
        className="sidebar-logo"
        style={{
          padding: '16px 20px',
          height: '64px',
          borderBottom: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexShrink: 0,
        }}
      >
        <div>
          <div className="sidebar-logo-text gold-gradient-text" style={{ fontSize: 15 }}>
            GenuAI Technologies
          </div>
          <span className="sidebar-logo-sub" style={{ fontSize: 10, color: '#334155', fontWeight: 700, letterSpacing: '0.5px', textTransform: 'uppercase' }}>
            Operational Control Center
          </span>
        </div>
        {onCloseMobile && (
          <button
            onClick={onCloseMobile}
            className="sidebar-close-btn"
            aria-label="Close sidebar"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 32,
              height: 32,
              borderRadius: 6,
              background: '#f8fafc',
              border: '1px solid var(--border)',
              color: '#64748b',
              cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* Workspace Identity — matches Company Dashboard workspace block */}
      <div
        className="sidebar-workspace"
        style={{
          padding: '10px 18px',
          background: '#fafaf9',
          borderBottom: '1px solid var(--border)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
          <span className="sidebar-workspace-label" style={{ margin: 0, fontSize: 10 }}>
            WORKSPACE
          </span>
          <span className="gold-badge" style={{ fontSize: 9.5, padding: '1px 6px', flexShrink: 0 }}>
            <span className="badge-dot" style={{ background: '#b8860b', width: 5, height: 5 }} />
            Active
          </span>
        </div>
        <div className="sidebar-workspace-name" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
          GenuAI Platform Administration
        </div>
      </div>

      {/* Navigation */}
      <nav
        className="sidebar-nav"
        style={{
          flex: '1 1 auto',
          minHeight: 0,
          overflowY: 'auto',
          padding: '14px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        {NAV_SECTIONS.map((section) => (
          <div key={section.title}>
            <div
              style={{
                fontSize: '10px',
                fontWeight: 800,
                color: '#94a3b8',
                letterSpacing: '0.8px',
                padding: '0 8px 6px',
                textTransform: 'uppercase',
              }}
            >
              {section.title}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {section.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href);
                const bStyle = getBadgeStyle(item.badgeColor);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onCloseMobile}
                    className={`sidebar-nav-item${active ? ' active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    style={{
                      borderLeft: active ? '3px solid #b8860b' : '3px solid transparent',
                    }}
                  >
                    <Icon
                      size={15}
                      style={{
                        color: active ? '#b8860b' : '#64748b',
                        flexShrink: 0,
                      }}
                    />
                    <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {item.label}
                    </span>
                    {item.badge !== undefined && (
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 700,
                          padding: '1px 6px',
                          borderRadius: '99px',
                          background: bStyle.bg,
                          color: bStyle.text,
                          border: `1px solid ${bStyle.border}`,
                          flexShrink: 0,
                        }}
                      >
                        {item.badge}
                      </span>
                    )}
                    {active && <ChevronRight size={13} style={{ color: '#b8860b', flexShrink: 0, marginLeft: 'auto' }} />}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* User Footer — matches Candidate Dashboard footer */}
      <div
        className="sidebar-footer"
        style={{
          padding: '12px 14px',
          borderTop: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#ffffff',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, overflow: 'hidden' }}>
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              background: 'linear-gradient(135deg, #1e293b, #334155)',
              color: '#b8860b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: 13,
              flexShrink: 0,
            }}
          >
            {adminUser.avatar}
          </div>
          <div style={{ overflow: 'hidden' }}>
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: '#1e293b',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {adminUser.name}
            </div>
            <div
              style={{
                fontSize: 10.5,
                color: '#64748b',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {adminUser.email || adminUser.role || 'Super Admin'}
            </div>
          </div>
        </div>
        <button
          onClick={logout}
          title="Log out"
          style={{
            background: 'none',
            border: 'none',
            color: '#94a3b8',
            cursor: 'pointer',
            padding: 6,
            borderRadius: 6,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
          aria-label="Log Out"
        >
          <LogOut size={16} />
        </button>
      </div>
    </aside>
  );
}
