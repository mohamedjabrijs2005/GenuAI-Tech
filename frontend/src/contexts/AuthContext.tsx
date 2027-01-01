'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import api, { setCsrfToken } from '@/lib/api';

interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
}

interface Company {
  id: string;
  name: string;
  verificationStatus: string;
  onboardingSubmitted?: boolean;
}

interface AuthContextType {
  user: User | null;
  company: Company | null;
  isLoading: boolean;
  candidateOnboardingSubmitted: boolean;
  login: (email: string, password: string, persona?: 'candidate' | 'company' | 'admin', rememberMe?: boolean, nextPath?: string | null) => Promise<void>;
  register: (data: RegisterData) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
}

interface RegisterData {
  termsAccepted: boolean;
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  companyName: string;
  website?: string;
  industry?: string;
  description?: string;
  location?: string;
  phone?: string;
  role?: string;
}

const AuthContext = createContext<AuthContextType | null>(null);

function purgeLegacyTokenStorage() {
  if (typeof window === 'undefined') return;
  try {
    // Purge legacy token entries left over from earlier builds that stored JWTs in localStorage.
    localStorage.removeItem('genuai_token');
  } catch (_) {}
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [candidateOnboardingSubmitted, setCandidateOnboardingSubmitted] = useState(false);
  const userRef = useRef<User | null>(null);
  const router = useRouter();

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const refreshAuth = useCallback(async () => {
    try {
      const { data } = await api.get('/auth/me');
      if (data?.user) {
        if (data.csrfToken) setCsrfToken(data.csrfToken);
        setUser(data.user);
        setCompany(data.company || null);
        setCandidateOnboardingSubmitted(data.candidateOnboardingSubmitted === true);
        localStorage.setItem('genuai_user', JSON.stringify(data.user));
        if (data.company) {
          localStorage.setItem('genuai_company', JSON.stringify(data.company));
        } else {
          localStorage.removeItem('genuai_company');
        }
        // Sync localStorage flag for candidate
        if (data.candidateOnboardingSubmitted === true && data.user?.id) {
          localStorage.setItem(`genuai_onboarding_done_${data.user.id}`, 'true');
        }
      } else {
        setCsrfToken(null);
        setUser(null);
        setCompany(null);
        setCandidateOnboardingSubmitted(false);
      }
    } catch (error: any) {
      // Never treat an unverified localStorage snapshot as an authenticated session.
      setCsrfToken(null);
      if (error.response?.status === 401 || error.response?.status === 403) {
        try {
          localStorage.removeItem('genuai_user');
          localStorage.removeItem('genuai_company');
        } catch (_) {}
      }
      setUser(null);
      setCompany(null);
      setCandidateOnboardingSubmitted(false);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    purgeLegacyTokenStorage();
    refreshAuth();

    // 1. Real-time synchronization on window focus and tab visibility change
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible' && userRef.current) {
        refreshAuth();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    // 2. Cross-tab real-time BroadcastChannel sync
    let syncChannel: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        syncChannel = new BroadcastChannel('genuai_status_sync');
        syncChannel.onmessage = (event) => {
          if (event?.data?.type === 'COMPANY_STATUS_UPDATED' || event?.data?.type === 'AUTH_SYNC') {
            refreshAuth();
          }
        };
      }
    } catch (_) {}

    // 3. Local custom event listener
    const onCustomSync = () => refreshAuth();
    window.addEventListener('genuai:company-status-updated', onCustomSync);

    // 4. Periodic background poll every 60 seconds to detect live admin verification changes
    const interval = setInterval(() => {
      if (typeof window !== 'undefined' && userRef.current) {
        refreshAuth();
      }
    }, 60000);

    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.removeEventListener('genuai:company-status-updated', onCustomSync);
      if (syncChannel) syncChannel.close();
      clearInterval(interval);
    };
  }, [refreshAuth]);

  const login = async (
    email: string,
    password: string,
    persona?: 'candidate' | 'company' | 'admin',
    rememberMe: boolean = false,
    nextPath?: string | null
  ) => {
    const trimmedEmail = email.trim().toLowerCase();

    const { data } = await api.post('/auth/login', {
      email: trimmedEmail,
      password,
      persona,
      rememberMe: rememberMe === true,
    });

    if (!data?.user) {
      throw new Error('Authentication failed: No session received');
    }

    purgeLegacyTokenStorage();
    setCsrfToken(data.csrfToken || null);
    localStorage.setItem('genuai_user', JSON.stringify(data.user));
    if (data.company) {
      localStorage.setItem('genuai_company', JSON.stringify(data.company));
    } else {
      localStorage.removeItem('genuai_company');
    }

    setUser(data.user);
    setCompany(data.company || null);
    setCandidateOnboardingSubmitted(data.candidateOnboardingSubmitted === true);

    const role = (data.user?.role || '').toUpperCase();
    const isAdmin = ['SUPER_ADMIN', 'VERIFICATION_ADMIN', 'SUPPORT_ADMIN', 'GENUAI_ADMIN', 'PLATFORM_ADMIN'].includes(role);
    const isCandidate = role === 'CANDIDATE' || role === 'APPLICANT' || role === 'USER';
    const userId = data.user?.id || '';

    const safeNext =
      typeof nextPath === 'string' && nextPath.startsWith('/') && !nextPath.startsWith('//') && !nextPath.includes('\\')
        ? nextPath
        : null;

    if (isAdmin) {
      router.push(safeNext && safeNext.startsWith('/admin') ? safeNext : '/admin');
      return;
    }

    if (isCandidate) {
      const onboardingDone = data.candidateOnboardingSubmitted === true;
      if (onboardingDone) {
        localStorage.setItem(`genuai_onboarding_done_${userId}`, 'true');
        router.push(safeNext && safeNext.startsWith('/candidate') ? safeNext : '/candidate');
      } else {
        localStorage.removeItem(`genuai_onboarding_done_${userId}`);
        router.push('/candidate/onboarding');
      }
    } else {
      // Company: use backend onboardingSubmitted flag as source of truth
      const onboardingSubmitted = data.company?.onboardingSubmitted === true;
      if (!onboardingSubmitted) {
        localStorage.removeItem(`genuai_onboarding_done_${userId}`);
        router.push('/company/onboarding');
      } else {
        localStorage.setItem(`genuai_onboarding_done_${userId}`, 'true');
        router.push(safeNext && safeNext.startsWith('/company') ? safeNext : '/company');
      }
    }
  };

  const register = async (formData: RegisterData) => {
    const { data } = await api.post('/auth/register', formData);

    if (!data?.user) {
      throw new Error('Registration failed: No session received');
    }

    purgeLegacyTokenStorage();
    setCsrfToken(data.csrfToken || null);
    localStorage.setItem('genuai_user', JSON.stringify(data.user));
    if (data.company) {
      localStorage.setItem('genuai_company', JSON.stringify(data.company));
    }

    setUser(data.user);
    setCompany(data.company || null);
    setCandidateOnboardingSubmitted(false);

    const role = (data.user?.role || '').toUpperCase();
    const isAdmin = ['SUPER_ADMIN', 'VERIFICATION_ADMIN', 'SUPPORT_ADMIN', 'GENUAI_ADMIN', 'ADMIN'].includes(role);
    const isCandidate = role === 'CANDIDATE' || role === 'APPLICANT' || role === 'USER';

    // New registration routing
    if (isAdmin) {
      router.push('/admin');
    } else if (isCandidate) {
      router.push('/candidate/onboarding');
    } else {
      router.push('/company/onboarding');
    }
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch (_) {
      // Proceed with local cleanup even if backend is unreachable.
    }
    purgeLegacyTokenStorage();
    setCsrfToken(null);
    localStorage.removeItem('genuai_user');
    localStorage.removeItem('genuai_company');
    localStorage.removeItem('genuai_candidate_profile');
    localStorage.removeItem('genuai_company_profile');
    setUser(null);
    setCompany(null);
    setCandidateOnboardingSubmitted(false);
    router.push('/login');
  };

  return (
    <AuthContext.Provider value={{ user, company, isLoading, candidateOnboardingSubmitted, login, register, logout, refreshAuth }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
