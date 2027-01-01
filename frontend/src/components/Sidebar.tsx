'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard, Building2, Briefcase, Target, ClipboardList,
  Users, Shield, Mic2, FileCheck, Settings,
  Bell, FileText, HandshakeIcon, LogOut, ChevronRight, CreditCard, ScrollText, BarChart3,
} from 'lucide-react';

interface NavItem {
  label: string;
  href: string;
  icon: any;
  comingSoon?: boolean;
}

interface NavSection {
  section: string;
  items: NavItem[];
}

const isV1Only = process.env.NEXT_PUBLIC_FEATURE_V1_ONLY === 'true';
const DEFERRED_COMPANY_HREFS = new Set(['/company/interviews', '/company/reports']);

const NAV: NavSection[] = [
  {
    section: '',
    items: [
      { label: 'Overview', href: '/company', icon: LayoutDashboard },
    ],
  },
  {
    section: 'Recruitment',
    items: [
      { label: 'Vacancies', href: '/company/vacancies', icon: Briefcase },
      { label: 'Role Readiness', href: '/company/readiness', icon: BarChart3 },
      { label: 'Candidates', href: '/company/candidates', icon: Users },
      { label: 'Interviews', href: '/company/interviews', icon: Mic2 },
    ],
  },
  {
    section: 'Organization',
    items: [
      { label: 'Departments', href: '/company/departments', icon: Building2 },
      { label: 'Company Profile', href: '/company/company-profile', icon: Building2 },
      { label: 'Team & Access', href: '/company/settings', icon: Settings },
    ],
  },
  {
    section: 'Review',
    items: [
      { label: 'Audit Log', href: '/company/audit', icon: ScrollText },
      { label: 'Notifications', href: '/company/notifications', icon: Bell },
      { label: 'Reports', href: '/company/reports', icon: FileText },
    ],
  },
].map((group) => ({
  ...group,
  items: isV1Only ? group.items.filter((item) => !DEFERRED_COMPANY_HREFS.has(item.href)) : group.items,
}));



import { X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

interface SidebarProps {
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export default function Sidebar({ isMobileOpen = false, onCloseMobile }: SidebarProps) {
  const pathname = usePathname();
  const { user, company, logout } = useAuth();

  const currentPath = (pathname || '/company').replace(/\/$/, '') || '/';

  // Compute all navigation item hrefs across sections
  const allHrefs = NAV.flatMap((section) => section.items.map((item) => item.href));

  // Determine the single most specific matching href for currentPath
  const activeHref = currentPath === '/company'
    ? '/company'
    : allHrefs
        .filter((h) => currentPath === h || (currentPath.startsWith(h + '/') && h !== '/company'))
        .sort((a, b) => b.length - a.length)[0] || '';

  const isActive = (href: string) => href === activeHref;

  const displayName = user ? `${user.firstName} ${user.lastName}`.trim() : 'User';
  const displayEmail = user?.email || '';
  const companyName = company?.name || 'Workspace';
  const rawStatus = (company?.verificationStatus || 'PENDING_VERIFICATION').toUpperCase();
  const getStatusBadge = () => {
    if (rawStatus === 'APPROVED' || rawStatus === 'VERIFIED') {
      return (
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999,
          background: 'rgba(184, 134, 11, 0.1)', color: '#a16207', border: '1px solid rgba(184, 134, 11, 0.25)',
          flexShrink: 0,
        }}>
          <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#a16207' }} />
          Approved
        </span>
      );
    }
    if (rawStatus === 'UNDER_REVIEW') {
      return (
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999,
          background: '#fffbeb', color: '#92400e', border: '1px solid #fde68a',
          flexShrink: 0,
        }}>
          <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#b8860b' }} />
          Under Review
        </span>
      );
    }
    if (rawStatus === 'ADDITIONAL_INFORMATION_REQUIRED' || rawStatus === 'CHANGES_REQUESTED') {
      return (
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999,
          background: 'rgba(180,83,9, 0.1)', color: '#b45309', border: '1px solid rgba(180,83,9, 0.25)',
          flexShrink: 0,
        }}>
          <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#b45309' }} />
          Action Req.
        </span>
      );
    }
    if (rawStatus === 'REJECTED' || rawStatus === 'SUSPENDED') {
      return (
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999,
          background: 'rgba(239, 68, 68, 0.1)', color: '#dc2626', border: '1px solid rgba(239, 68, 68, 0.25)',
          flexShrink: 0,
        }}>
          <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#dc2626' }} />
          {rawStatus === 'SUSPENDED' ? 'Suspended' : 'Rejected'}
        </span>
      );
    }
    return (
      <span style={{
        display: 'inline-flex', alignItems: 'center', gap: 4,
        fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999,
        background: 'rgba(180,83,9, 0.1)', color: '#b45309', border: '1px solid rgba(180,83,9, 0.25)',
        flexShrink: 0,
      }}>
        <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#b45309' }} />
        Pending
      </span>
    );
  };
  const initials = user ? `${user.firstName?.[0] || 'U'}${user.lastName?.[0] || ''}`.toUpperCase() : 'U';

  return (
    <aside
      className={`sidebar ${isMobileOpen ? 'open' : ''}`}
      role="navigation"
      aria-label="Main navigation"
    >
      {/* BRANDING HEADER */}
      <div className="sidebar-logo" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div className="sidebar-logo-text gold-gradient-text" style={{ fontSize: 15 }}>GenuAI Technologies</div>
          <span className="sidebar-logo-sub">Enterprise Suite</span>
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

      {/* Company Workspace */}
      <div className="sidebar-workspace" style={{ padding: '12px 18px', borderBottom: '1px solid var(--border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
          <span className="sidebar-workspace-label" style={{ margin: 0, fontSize: 10, letterSpacing: '0.8px', fontWeight: 800, color: '#64748b' }}>
            WORKSPACE
          </span>
          {getStatusBadge()}
        </div>
        <div className="sidebar-workspace-name" style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {companyName}
        </div>
      </div>

      {/* Navigation */}
      <nav className="sidebar-nav">
        {NAV.map((group) => (
          <div key={group.section || 'root'}>
            {group.section && <div className="sidebar-section-label">{group.section}</div>}
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  onClick={onCloseMobile}
                  className={`sidebar-nav-item${active ? ' active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  style={item.comingSoon ? { opacity: 0.7 } : undefined}
                >
                  <Icon size={16} style={{ color: active ? '#334155' : undefined }} />
                  <span>{item.label}</span>
                  {item.comingSoon && (
                    <span style={{
                      marginLeft: 'auto',
                      fontSize: '9px',
                      fontWeight: 700,
                      padding: '1px 5px',
                      borderRadius: '4px',
                      background: 'rgba(148, 163, 184, 0.15)',
                      color: 'var(--text-muted)',
                      letterSpacing: '0.03em',
                      textTransform: 'uppercase',
                    }}>
                      Soon
                    </span>
                  )}
                  {active && !item.comingSoon && <ChevronRight size={13} style={{ marginLeft: 'auto', color: '#334155' }} />}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* User Footer */}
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
              width: 34,
              height: 34,
              borderRadius: '50%',
              background: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)',
              border: '1px solid #d4af37',
              color: '#854d0e',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: 13,
              flexShrink: 0,
            }}
          >
            {initials}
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
              {displayName}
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
              {displayEmail || user?.role?.replace('_', ' ') || 'Company Admin'}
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
