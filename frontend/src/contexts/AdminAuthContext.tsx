'use client';

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { AdminRole, adminDataService } from '@/lib/adminDataService';
import api from '@/lib/api';

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  avatar: string;
  department: string;
}

export type RealtimeStatus = 'Connected' | 'Reconnecting' | 'Offline';

interface AdminAuthContextType {
  adminUser: AdminUser;
  isAuthorized: boolean;
  isAuthLoading: boolean;
  redirectTo: string | null;
  setAdminRole: (role: AdminRole) => void;
  realtimeStatus: RealtimeStatus;
  setRealtimeStatus: (status: RealtimeStatus) => void;
  isSearchOpen: boolean;
  setIsSearchOpen: (open: boolean) => void;
  isHelpOpen: boolean;
  setIsHelpOpen: (open: boolean) => void;
  unreadNotificationsCount: number;
  hasPermission: (permission: AdminPermission) => boolean;
  canAccessSensitive: boolean;
}

export type AdminPermission =
  | 'verify_company'
  | 'govern_vacancy'
  | 'govern_assessment'
  | 'manage_users'
  | 'moderate_content'
  | 'resolve_disputes'
  | 'inspect_evidence'
  | 'manage_taxonomy'
  | 'manage_security'
  | 'view_audit'
  | 'manage_settings'
  | 'view_system';

const ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  'Super Admin': [
    'verify_company',
    'govern_vacancy',
    'govern_assessment',
    'manage_users',
    'moderate_content',
    'resolve_disputes',
    'inspect_evidence',
    'manage_taxonomy',
    'manage_security',
    'view_audit',
    'manage_settings',
    'view_system',
  ],
  'Verification Admin': [
    'verify_company',
    'govern_vacancy',
    'govern_assessment',
    'view_audit',
    'view_system',
  ],
  'Trust & Safety Admin': [
    'moderate_content',
    'resolve_disputes',
    'inspect_evidence',
    'manage_users',
    'view_audit',
    'view_system',
  ],
  'Support Admin': [
    'resolve_disputes',
    'moderate_content',
    'view_audit',
    'view_system',
  ],
  'Read-only Admin': [
    'view_audit',
    'view_system',
  ],
};

const GUEST_ADMIN: AdminUser = {
  id: '',
  name: '',
  email: '',
  role: 'Read-only Admin',
  avatar: '',
  department: 'Platform Governance & Trust',
};

const BACKEND_ROLE_TO_ADMIN_ROLE: Record<string, AdminRole> = {
  SUPER_ADMIN: 'Super Admin',
  GENUAI_ADMIN: 'Super Admin',
  VERIFICATION_ADMIN: 'Verification Admin',
  SUPPORT_ADMIN: 'Support Admin',
};

const AdminAuthContext = createContext<AdminAuthContextType | null>(null);

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const [adminUser, setAdminUser] = useState<AdminUser>(GUEST_ADMIN);
  const [isAuthorized, setIsAuthorized] = useState<boolean>(false);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [redirectTo, setRedirectTo] = useState<string | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('Connected');
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(false);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(0);

  useEffect(() => {
    let active = true;

    async function verifyAdminSession() {
      try {
        const token = typeof window !== 'undefined' ? localStorage.getItem('genuai_token') : null;
        if (!token) {
          if (active) {
            setIsAuthorized(false);
            setRedirectTo('/login');
          }
          return;
        }

        const { data } = await api.get('/auth/me');
        const user = data?.user;
        const rawRole = String(user?.role || '').toUpperCase();
        const mappedRole = BACKEND_ROLE_TO_ADMIN_ROLE[rawRole];

        if (!user || !mappedRole) {
          if (active) {
            setIsAuthorized(false);
            if (['CANDIDATE', 'APPLICANT', 'USER'].includes(rawRole)) {
              setRedirectTo('/candidate');
            } else if (user) {
              setRedirectTo('/company');
            } else {
              setRedirectTo('/login');
            }
          }
          return;
        }

        const email = user.email || '';
        const firstName = user.firstName || user.first_name || '';
        const lastName = user.lastName || user.last_name || '';
        let name = `${firstName} ${lastName}`.trim();
        if (!name && email) {
          const localPart = email.split('@')[0];
          name = localPart.charAt(0).toUpperCase() + localPart.slice(1);
        }
        const initials =
          name
            .split(' ')
            .map((n: string) => n[0])
            .join('')
            .toUpperCase()
            .slice(0, 2) || 'AD';

        if (active) {
          setAdminUser({
            id: user.id,
            name,
            email,
            role: mappedRole,
            avatar: initials,
            department: 'Platform Governance & Trust',
          });
          setIsAuthorized(true);
          setRedirectTo(null);
        }
      } catch {
        if (active) {
          setAdminUser(GUEST_ADMIN);
          setIsAuthorized(false);
          setRedirectTo('/login');
        }
      } finally {
        if (active) setIsAuthLoading(false);
      }
    }

    verifyAdminSession();

    const updateCounts = () => {
      const notifs = adminDataService.getNotifications();
      setUnreadNotificationsCount(notifs.filter((n) => !n.read).length);
    };

    updateCounts();
    const unsubscribe = adminDataService.subscribe(updateCounts);

    // Keyboard shortcut for Cmd+K / Ctrl+K search
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const setAdminRole = (role: AdminRole) => {
    // Only a verified Super Admin session may preview lower role scopes in UI
    if (!isAuthorized || adminUser.role !== 'Super Admin') return;
    setAdminUser((prev) => ({ ...prev, role }));
  };

  const hasPermission = (permission: AdminPermission): boolean => {
    if (!isAuthorized) return false;
    const permissions = ROLE_PERMISSIONS[adminUser.role] || [];
    return permissions.includes(permission);
  };

  const canAccessSensitive =
    isAuthorized && (adminUser.role === 'Super Admin' || adminUser.role === 'Trust & Safety Admin');

  return (
    <AdminAuthContext.Provider
      value={{
        adminUser,
        isAuthorized,
        isAuthLoading,
        redirectTo,
        setAdminRole,
        realtimeStatus,
        setRealtimeStatus,
        isSearchOpen,
        setIsSearchOpen,
        isHelpOpen,
        setIsHelpOpen,
        unreadNotificationsCount,
        hasPermission,
        canAccessSensitive,
      }}
    >
      {children}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth() {
  const context = useContext(AdminAuthContext);
  if (!context) {
    throw new Error('useAdminAuth must be used within an AdminAuthProvider');
  }
  return context;
}
