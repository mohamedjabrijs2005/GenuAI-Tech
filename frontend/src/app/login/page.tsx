'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Script from 'next/script';
import {
  Eye, EyeOff, Lock, Mail,
  AlertCircle, ArrowRight, Building2, User,
  ShieldCheck, X, CheckCircle2, ArrowLeft,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import api, { setCsrfToken } from '@/lib/api';
import { getApiBaseUrl } from '@/lib/env';
import toast from 'react-hot-toast';

type UserPersona = 'candidate' | 'company' | 'admin';

interface PersonaConfig {
  label: string;
  cardSubtitle: string;
  emailLabel: string;
  emailPlaceholder: string;
  submitText: string;
  allowRegister: boolean;
}

const PERSONA_CONFIG: Record<UserPersona, PersonaConfig> = {
  candidate: {
    label: 'Candidate',
    cardSubtitle: 'Access your recruitment workspace & evidence locker',
    emailLabel: 'Email Address',
    emailPlaceholder: 'you@example.com',
    submitText: 'Sign In to Workspace',
    allowRegister: true,
  },
  company: {
    label: 'Company',
    cardSubtitle: 'Manage vacancies & evaluate candidate evidence',
    emailLabel: 'Work Email',
    emailPlaceholder: 'recruiter@company.com',
    submitText: 'Access Company Portal',
    allowRegister: true,
  },
  admin: {
    label: 'Admin',
    cardSubtitle: 'GenuAI platform compliance & audit console',
    emailLabel: 'Admin Email',
    emailPlaceholder: 'admin@genuai.io',
    submitText: 'Enter Governance Console',
    allowRegister: false,
  },
};

export default function AuthPage() {
  const router = useRouter();
  const { login, register: authRegister, refreshAuth } = useAuth();
  const oauthHandledRef = useRef(false);

  const [persona, setPersona] = useState<UserPersona>('candidate');
  const [isLogin, setIsLogin] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [nextPath, setNextPath] = useState<string | null>(null);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
    companyName: '',
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const roleParam = params.get('role');
      const modeParam = params.get('mode');
      const errorParam = params.get('error');
      const oauthStatus = params.get('oauth');
      const targetParam = params.get('target');
      const nextParam = params.get('next');

      if (modeParam === 'register' && roleParam !== 'admin') setIsLogin(false);
      if (roleParam === 'candidate') setPersona('candidate');
      else if (roleParam === 'company') setPersona('company');
      else if (roleParam === 'admin') {
        setPersona('admin');
        setIsLogin(true);
      }
      if (nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') && !nextParam.includes('\\')) {
        setNextPath(nextParam);
      }

      if (errorParam) {
        setError(errorParam);
        toast.error(errorParam);
      }

      // Handle OAuth redirect arrival (session cookie was set server-side; no token in URL)
      if (oauthStatus === 'success' && !oauthHandledRef.current) {
        oauthHandledRef.current = true;
        const safeTarget =
          targetParam && targetParam.startsWith('/') && !targetParam.startsWith('//') && !targetParam.includes('\\')
            ? targetParam
            : '/candidate';
        try {
          localStorage.removeItem('genuai_token');
        } catch (_) {}
        refreshAuth()
          .then(() => {
            toast.success('Successfully authenticated with Google!');
            router.replace(safeTarget);
          })
          .catch(() => {
            toast.error('Could not complete Google sign-in. Please try again.');
          });
      }
    }
  }, [router, refreshAuth]);

  const config = PERSONA_CONFIG[persona];

  const handlePersonaChange = (p: UserPersona) => {
    setPersona(p);
    if (!PERSONA_CONFIG[p].allowRegister) {
      setIsLogin(true);
    }
    setError('');
  };

  const set = (k: string, v: string) => {
    setForm((prev) => ({ ...prev, [k]: v }));
    if (error) setError('');
  };

  const validateEmail = (email: string) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const getPasswordStrength = (pass: string) => {
    if (!pass) return { score: 0, label: '', color: '#e2e8f0' };
    let score = 0;
    if (pass.length >= 6) score++;
    if (pass.length >= 8) score++;
    if (/[A-Z]/.test(pass) && /[0-9]/.test(pass)) score++;
    if (/[^A-Za-z0-9]/.test(pass)) score++;
    if (score <= 1) return { score: 1, label: 'Weak', color: '#ef4444' };
    if (score <= 3) return { score: 2, label: 'Good', color: '#b45309' };
    return { score: 3, label: 'Strong', color: '#b8860b' };
  };

  const validate = () => {
    if (!form.email?.trim()) return 'Please enter your email address.';
    if (!validateEmail(form.email)) return 'Please enter a valid email address.';
    if (!form.password?.trim()) return 'Please enter your password.';
    if (!isLogin && config.allowRegister) {
      if (!agreedTerms) return 'Please agree to the Terms of Service & Privacy Policy.';
      if (!form.name.trim()) return 'Full name is required.';
      if (persona === 'company' && !form.companyName.trim()) return 'Company name is required.';
      if (form.password.length < 8) return 'Password must be at least 8 characters.';
      if (form.password !== form.confirmPassword) return 'Passwords do not match.';
    }
    return null;
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const err = validate();
    if (err) { setError(err); return; }
    setLoading(true);
    setError('');
    setEmailError('');
    try {
      if (isLogin) {
        await login(form.email.trim().toLowerCase(), form.password, persona, rememberMe, nextPath);
      } else {
        const nameParts = form.name.trim().split(' ');
        const firstName = nameParts[0] || 'User';
        const lastName = nameParts.slice(1).join(' ') || 'Member';
        await authRegister({
          firstName, lastName,
          email: form.email.trim(),
          password: form.password,
          termsAccepted: agreedTerms,
          role: persona === 'admin' ? 'SUPER_ADMIN' : (persona === 'candidate' ? 'CANDIDATE' : 'COMPANY_OWNER'),
          companyName: persona === 'company'
            ? (form.companyName.trim() || 'My Company')
            : (persona === 'admin' ? 'GenuAI Administration' : 'Candidate Workspace'),
        });
      }
    } catch (e: any) {
      if (e.response?.status === 409) {
        const msg =
          typeof e.response?.data?.error === 'string'
            ? e.response.data.error
            : 'This email is already registered. Log in or contact support.';
        setEmailError(msg);
        return;
      }
      const rawError = e.response?.data?.error;
      const errorText = typeof rawError === 'string'
        ? rawError
        : (rawError && typeof rawError === 'object' ? (rawError.message || JSON.stringify(rawError)) : null);

      const isTimeout = e.code === 'ECONNABORTED' || String(e.message || '').includes('timeout');
      const msg = errorText || (
        isTimeout
          ? 'The cloud server took longer than expected to respond (it may be waking up from sleep). Please click sign in again.'
          : e.code === 'ERR_NETWORK'
          ? 'Cannot reach the login service. Check that the backend is running and your network connection is active.'
          : (typeof e.message === 'string' ? e.message : 'Authentication failed. Please check your credentials.')
      );
      setError(String(msg));
      toast.error(String(msg));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail || !validateEmail(forgotEmail)) {
      toast.error('Please enter a valid email address');
      return;
    }
    try {
      await api.post('/auth/forgot-password', { email: forgotEmail.trim().toLowerCase() });
      setForgotSent(true);
      toast.success('Reset instructions sent if an account exists.');
      setTimeout(() => {
        setShowForgotModal(false);
        setForgotSent(false);
        setForgotEmail('');
      }, 3000);
    } catch (err: any) {
      const rawErr = err.response?.data?.error;
      const errMsg = typeof rawErr === 'string'
        ? rawErr
        : (rawErr && typeof rawErr === 'object' ? (rawErr.message || JSON.stringify(rawErr)) : null);
      toast.error(errMsg || err.message || 'Failed to submit reset request.');
    }
  };

  const handleGoogleSignIn = async () => {
    if (persona === 'admin') {
      toast.error('Google Sign-In is not available for admin accounts.');
      return;
    }

    // Role to pass to Google OAuth flow
    const selectedRole = persona === 'company' ? 'COMPANY' : 'CANDIDATE';

    // If client ID is present and GSI is initialized, use GSI popup, otherwise redirect to backend /api/auth/google
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (typeof window !== 'undefined' && (window as any).google?.accounts?.id && clientId) {
      try {
        setLoading(true);
        (window as any).google.accounts.id.initialize({
          client_id: clientId,
          callback: async (response: any) => {
            try {
              const res = await api.post('/auth/google', {
                idToken: response.credential,
                requestedRole: persona === 'company' ? 'COMPANY_OWNER' : 'CANDIDATE',
                companyName: form.companyName || undefined,
                termsAccepted: agreedTerms,
              });
              if (res.data?.user) {
                try {
                  localStorage.removeItem('genuai_token');
                } catch (_) {}
                setCsrfToken(res.data.csrfToken || null);
                await refreshAuth();
                toast.success('Signed in with Google!');
                const r = String(res.data.user?.role || '').toUpperCase();
                router.push(r === 'COMPANY_OWNER' || r === 'COMPANY' ? '/company' : '/candidate');
              }
            } catch (err: any) {
              toast.error(err.response?.data?.error || 'Google authentication failed.');
            } finally {
              setLoading(false);
            }
          },
        });
        (window as any).google.accounts.id.prompt();
        return;
      } catch (_) {
        // Fall back to server redirect
      }
    }

    // Default OAuth 2.0 redirect flow via GET /api/auth/google
    const apiBase = getApiBaseUrl();
    const consentQuery = !isLogin && agreedTerms ? '&termsAccepted=true' : '';
    const authUrl = `${apiBase}/auth/google?role=${selectedRole}&returnTo=/login${consentQuery}`;
    window.location.href = authUrl;
  };

  const passStrength = getPasswordStrength(form.password);

  const personaIcons: Record<UserPersona, React.ReactNode> = {
    candidate: <User size={14} />,
    company: <Building2 size={14} />,
    admin: <ShieldCheck size={14} />,
  };

  return (
    <div className="auth-page-wrapper" style={{
      fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
    }}>

      {/* ─── FULL-SCREEN BACKGROUND IMAGE ─── */}
      <div style={{
        position: 'fixed',
        inset: 0,
        backgroundImage: "url('/auth-hero.jpg')",
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
        zIndex: 0,
      }} />

      {/* ─── PLEASANT AMBIENT OVERLAY ─── */}
      <div style={{
        position: 'fixed',
        inset: 0,
        background: 'radial-gradient(ellipse at 50% 50%, rgba(10, 16, 32, 0.4) 0%, rgba(6, 10, 24, 0.76) 100%)',
        backdropFilter: 'blur(1.5px)',
        zIndex: 1,
      }} />

      {/* ─── TOP NAVIGATION: RETURN HOME ─── */}
      <header className="auth-top-nav">
        <Link
          href="/"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            color: 'rgba(255,255,255,0.85)',
            textDecoration: 'none',
            fontSize: 13,
            fontWeight: 700,
            padding: '7px 14px',
            borderRadius: 99,
            background: 'rgba(255,255,255,0.08)',
            border: '1px solid rgba(255,255,255,0.18)',
            backdropFilter: 'blur(8px)',
            transition: 'all 0.2s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'rgba(255,255,255,0.16)';
            e.currentTarget.style.color = '#fff';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
            e.currentTarget.style.color = 'rgba(255,255,255,0.85)';
          }}
        >
          <ArrowLeft size={14} /> Back to Home
        </Link>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: 600 }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#d4af37' }} />
          Verified Secure Platform
        </div>
      </header>

      {/* ─── FLOATING PLEASANT AUTH CARD ─── */}
      <main className="auth-card">

        {/* BRANDING HEADER — MATCHES TOP-LEFT OF DASHBOARD EXACTLY */}
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <Link href="/" style={{ textDecoration: 'none', display: 'inline-block' }}>
            <div
              className="sidebar-logo-text gold-gradient-text"
              style={{
                fontSize: 22,
                fontWeight: 900,
                letterSpacing: '-0.4px',
                lineHeight: 1.15,
                textAlign: 'center',
              }}
            >
              GenuAI Technologies
            </div>
            <div
              style={{
                fontSize: 10,
                color: '#334155',
                fontWeight: 800,
                letterSpacing: '0.8px',
                textTransform: 'uppercase',
                textAlign: 'center',
                marginTop: 4,
              }}
            >
              Recruitment Intelligence
            </div>
          </Link>
        </div>

        {/* PERSONA TABS */}
        <div style={{
          display: 'flex',
          gap: 4,
          background: '#f3f1ec',
          borderRadius: 12,
          padding: 4,
          marginBottom: 22,
        }}>
          {(['candidate', 'company', 'admin'] as UserPersona[]).map((p) => (
            <button
              key={p}
              type="button"
              id={`auth-persona-tab-${p}`}
              onClick={() => handlePersonaChange(p)}
              style={{
                flex: 1,
                padding: '8px 6px',
                borderRadius: 9,
                border: 'none',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 700,
                fontFamily: 'inherit',
                transition: 'all 0.18s ease',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                background: persona === p ? '#ffffff' : 'transparent',
                color: persona === p ? '#334155' : '#64748b',
                boxShadow: persona === p ? '0 2px 8px rgba(0,0,0,0.08)' : 'none',
              }}
            >
              {personaIcons[p]}
              {PERSONA_CONFIG[p].label}
            </button>
          ))}
        </div>

        {/* FORM TITLE & SUBTITLE */}
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <h1 style={{ fontSize: 22, fontWeight: 900, color: '#0f172a', letterSpacing: '-0.4px', margin: '0 0 5px' }}>
            {isLogin
              ? (persona === 'admin' ? 'Governance Sign In' : 'Welcome Back')
              : (persona === 'company' ? 'Register Company' : (persona === 'admin' ? 'Register Admin Account' : 'Create Candidate Account'))}
          </h1>
          <p style={{ fontSize: 13, color: '#64748b', margin: 0, lineHeight: 1.45 }}>
            {isLogin
              ? config.cardSubtitle
              : (persona === 'admin' ? 'Platform compliance & audit administration' : 'Transparent, requirement-centered recruitment')}
          </p>
        </div>

        {/* SIGN IN / REGISTER TOGGLE PILL */}
        {config.allowRegister && (
          <div style={{
            display: 'flex',
            marginBottom: 20,
            background: '#f8f7f5',
            borderRadius: 10,
            padding: 3,
            border: '1px solid #ece9e0',
          }}>
            {[{ id: 'auth-mode-signin', label: 'Sign In', active: isLogin }, { id: 'auth-mode-register', label: 'Create Account', active: !isLogin }].map((btn) => (
              <button
                key={btn.id}
                id={btn.id}
                type="button"
                onClick={() => { setIsLogin(btn.label === 'Sign In'); setError(''); }}
                style={{
                  flex: 1,
                  padding: '7px 12px',
                  borderRadius: 8,
                  border: 'none',
                  fontFamily: 'inherit',
                  cursor: 'pointer',
                  fontSize: 12.5,
                  fontWeight: 700,
                  transition: 'all 0.18s ease',
                  background: btn.active ? '#ffffff' : 'transparent',
                  color: btn.active ? '#0f172a' : '#94a3b8',
                  boxShadow: btn.active ? '0 1px 4px rgba(0,0,0,0.06)' : 'none',
                }}
              >
                {btn.label}
              </button>
            ))}
          </div>
        )}

        {/* ERROR NOTICE */}
        {error && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            fontSize: 12.5,
            fontWeight: 600,
            padding: '9px 12px',
            borderRadius: 10,
            marginBottom: 16,
          }}>
            <AlertCircle size={14} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {/* FORM FIELDS */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>

          {/* REGISTER EXTRA FIELDS */}
          {!isLogin && config.allowRegister && (
            <>
              <div className="auth-name-grid" style={{ display: 'grid', gridTemplateColumns: persona === 'company' ? '1fr 1fr' : '1fr', gap: 10 }}>
                <div>
                  <label style={labelStyle}>Full Name</label>
                  <div style={inputWrapStyle}>
                    <User size={14} style={iconStyle} />
                    <input
                      type="text"
                      placeholder="e.g. Alex Morgan"
                      value={form.name}
                      onChange={(e) => set('name', e.target.value)}
                      style={inputStyle}
                      className="auth-input"
                      required
                    />
                  </div>
                </div>
                {persona === 'company' && (
                  <div>
                    <label style={labelStyle}>Company Name</label>
                    <div style={inputWrapStyle}>
                      <Building2 size={14} style={iconStyle} />
                      <input
                        type="text"
                        placeholder="e.g. Acme Corp"
                        value={form.companyName}
                        onChange={(e) => set('companyName', e.target.value)}
                        style={inputStyle}
                        className="auth-input"
                        required
                      />
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* EMAIL */}
          <div>
            <label style={labelStyle}>{config.emailLabel}</label>
            <div style={inputWrapStyle}>
              <Mail size={14} style={iconStyle} />
              <input
                type="email"
                placeholder={config.emailPlaceholder}
                autoComplete="email"
                value={form.email}
                onChange={(e) => {
                  set('email', e.target.value);
                  if (emailError) setEmailError('');
                }}
                style={emailError ? { ...inputStyle, borderColor: '#dc2626' } : inputStyle}
                className="auth-input"
                required
              />
            </div>
            {emailError && (
              <p role="alert" style={{ fontSize: 12, color: '#dc2626', marginTop: 5, fontWeight: 600 }}>
                {emailError}
              </p>
            )}
          </div>

          {/* PASSWORD */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
              <label style={{ ...labelStyle, marginBottom: 0 }}>Password</label>
              {isLogin && (
                <button
                  type="button"
                  onClick={() => { setForgotEmail(form.email || ''); setShowForgotModal(true); }}
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: '#b8860b',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div style={inputWrapStyle}>
              <Lock size={14} style={iconStyle} />
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="Enter your password"
                autoComplete={isLogin ? 'current-password' : 'new-password'}
                value={form.password}
                onChange={(e) => set('password', e.target.value)}
                style={{ ...inputStyle, paddingRight: 40 }}
                className="auth-input"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  position: 'absolute',
                  right: 12,
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#94a3b8',
                  display: 'flex',
                  alignItems: 'center',
                  padding: 0,
                }}
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            {/* STRENGTH INDICATOR */}
            {!isLogin && form.password && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                <div style={{ flex: 1, display: 'flex', gap: 4, height: 3 }}>
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      style={{
                        flex: 1,
                        borderRadius: 2,
                        background: passStrength.score >= n ? passStrength.color : '#e2e8f0',
                        transition: 'background 0.2s',
                      }}
                    />
                  ))}
                </div>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: passStrength.color }}>
                  {passStrength.label}
                </span>
              </div>
            )}
          </div>

          {/* CONFIRM PASSWORD */}
          {!isLogin && config.allowRegister && (
            <div>
              <label style={labelStyle}>Confirm Password</label>
              <div style={inputWrapStyle}>
                <Lock size={14} style={iconStyle} />
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  placeholder="Re-enter your password"
                  autoComplete="new-password"
                  value={form.confirmPassword}
                  onChange={(e) => set('confirmPassword', e.target.value)}
                  style={{ ...inputStyle, paddingRight: 40 }}
                  className="auth-input"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  style={{
                    position: 'absolute',
                    right: 12,
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#94a3b8',
                    display: 'flex',
                    alignItems: 'center',
                    padding: 0,
                  }}
                >
                  {showConfirmPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
          )}

          {/* REMEMBER ME */}
          {isLogin && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#64748b', cursor: 'pointer' }}>
              <input
                type="checkbox"
                id="remember-me"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                style={{ accentColor: '#b8860b', width: 14, height: 14 }}
              />
              Stay signed in on this device (7 days)
            </label>
          )}

          {/* TERMS CHECKBOX */}
          {!isLogin && (
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 11.5, color: '#475569', cursor: 'pointer', lineHeight: 1.5 }}>
              <input
                type="checkbox"
                id="terms-cb"
                checked={agreedTerms}
                onChange={(e) => setAgreedTerms(e.target.checked)}
                style={{ accentColor: '#b8860b', marginTop: 2, flexShrink: 0 }}
              />
              <span>
                I agree to the{' '}
                <span
                  onClick={(e) => { e.preventDefault(); setShowTermsModal(true); }}
                  style={{ color: '#b8860b', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer' }}
                >
                  Terms of Service
                </span>{' '}and{' '}
                <span
                  onClick={(e) => { e.preventDefault(); setShowTermsModal(true); }}
                  style={{ color: '#b8860b', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer' }}
                >
                  Privacy Policy
                </span>
              </span>
            </label>
          )}

          {/* PRIMARY SUBMIT BUTTON */}
          <button
            type="submit"
            id="auth-submit-btn"
            disabled={loading}
            style={{
              width: '100%',
              height: 48,
              borderRadius: 12,
              border: 'none',
              background: loading
                ? '#b8860b'
                : 'linear-gradient(135deg, #946a0a 0%, #a87a0e 100%)',
              color: '#ffffff',
              fontSize: 14,
              fontWeight: 800,
              fontFamily: 'inherit',
              cursor: loading ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              boxShadow: '0 4px 18px rgba(184, 134, 11, 0.35)',
              transition: 'all 0.2s ease',
              marginTop: 4,
              letterSpacing: '0.1px',
            }}
          >
            {loading ? (
              <span style={{
                width: 18,
                height: 18,
                border: '2.5px solid rgba(255,255,255,0.4)',
                borderTopColor: '#ffffff',
                borderRadius: '50%',
                animation: 'auth-spin 0.75s linear infinite',
                display: 'inline-block',
              }} />
            ) : isLogin ? (
              <>{config.submitText} <ArrowRight size={15} /></>
            ) : (
              <>{persona === 'company' ? 'Register Company' : (persona === 'admin' ? 'Create Admin Account' : 'Complete Registration')} <ArrowRight size={15} /></>
            )}
          </button>
        </form>

        {/* GOOGLE SIGN IN */}
        {persona !== 'admin' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '18px 0 14px' }}>
              <div style={{ flex: 1, height: 1, background: '#ece9e0' }} />
              <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>or</span>
              <div style={{ flex: 1, height: 1, background: '#ece9e0' }} />
            </div>

            <button
              id="auth-google-btn"
              type="button"
              onClick={handleGoogleSignIn}
              style={{
                width: '100%',
                height: 44,
                borderRadius: 12,
                border: '1.5px solid #e8e4db',
                background: '#ffffff',
                color: '#334155',
                fontSize: 13,
                fontWeight: 600,
                fontFamily: 'inherit',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                transition: 'all 0.18s ease',
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = '#b8860b';
                e.currentTarget.style.boxShadow = '0 3px 12px rgba(184, 134, 11, 0.12)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = '#e8e4db';
                e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,0.04)';
              }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
              </svg>
              Continue with Google
            </button>
          </>
        )}

        {/* ADMIN RESTRICTION NOTE */}
        {persona === 'admin' && (
          <p style={{ fontSize: 11.5, color: '#64748b', textAlign: 'center', marginTop: 14 }}>
            Restricted to authorized <strong style={{ color: '#b8860b' }}>GenuAI Governance</strong> administrators.
          </p>
        )}

        {/* FOOTER LINKS */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
          justifyContent: 'center',
          marginTop: 22,
          paddingTop: 16,
          borderTop: '1px solid #f0ebe0',
          fontSize: 11.5,
          color: '#94a3b8',
        }}>
          {[['/', 'Home'], ['/privacy', 'Privacy'], ['/terms', 'Terms'], ['/trust', 'Trust Center']].map(([href, label], i) => (
            <React.Fragment key={i}>
              {i > 0 && <span style={{ color: '#d8d4cc', fontSize: 8 }}>•</span>}
              <Link
                href={href}
                style={{ color: '#94a3b8', textDecoration: 'none', fontWeight: 600, transition: 'color 0.15s' }}
                onMouseEnter={(e) => (e.currentTarget.style.color = '#b8860b')}
                onMouseLeave={(e) => (e.currentTarget.style.color = '#94a3b8')}
              >
                {label}
              </Link>
            </React.Fragment>
          ))}
        </div>
      </main>

      {/* ─── FORGOT PASSWORD MODAL ─── */}
      {showForgotModal && (
        <div onClick={() => setShowForgotModal(false)} style={modalBackdropStyle}>
          <div onClick={(e) => e.stopPropagation()} style={modalStyle}>
            <div style={modalHeaderStyle}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#0f172a' }}>Reset Password</h3>
              <button type="button" onClick={() => setShowForgotModal(false)} style={modalCloseStyle}><X size={16} /></button>
            </div>
            <p style={{ fontSize: 13, color: '#475569', margin: '0 0 18px', lineHeight: 1.55 }}>
              Enter your registered email address and we will dispatch secure reset instructions.
            </p>
            <form onSubmit={handleForgotSubmit}>
              <div style={{ marginBottom: 14 }}>
                <label style={labelStyle}>Email Address</label>
                <div style={inputWrapStyle}>
                  <Mail size={14} style={iconStyle} />
                  <input
                    type="email"
                    placeholder="you@example.com"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    style={inputStyle}
                    className="auth-input"
                    required
                  />
                </div>
              </div>
              <button
                type="submit"
                style={{
                  width: '100%',
                  height: 44,
                  borderRadius: 10,
                  border: 'none',
                  background: 'linear-gradient(135deg, #946a0a 0%, #a87a0e 100%)',
                  color: '#ffffff',
                  fontSize: 13.5,
                  fontWeight: 800,
                  fontFamily: 'inherit',
                  cursor: 'pointer',
                  boxShadow: '0 3px 12px rgba(184, 134, 11, 0.25)',
                }}
              >
                {forgotSent ? '✓ Reset Link Sent!' : 'Send Reset Link'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ─── TERMS MODAL ─── */}
      {showTermsModal && (
        <div onClick={() => setShowTermsModal(false)} style={modalBackdropStyle}>
          <div onClick={(e) => e.stopPropagation()} style={{ ...modalStyle, maxWidth: 500 }}>
            <div style={modalHeaderStyle}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#0f172a' }}>Terms & Privacy Overview</h3>
              <button type="button" onClick={() => setShowTermsModal(false)} style={modalCloseStyle}><X size={16} /></button>
            </div>
            <div style={{ maxHeight: 300, overflowY: 'auto', paddingRight: 4, fontSize: 13, color: '#475569', lineHeight: 1.6 }}>
              <h4 style={{ color: '#0f172a', margin: '0 0 4px', fontSize: 13.5 }}>1. Objective Evidence Evaluation</h4>
              <p style={{ margin: '0 0 12px' }}>GenuAI provides role-specific evaluation workspaces. Scoring criteria and rubrics are based on transparent vacancy requirements.</p>
              <h4 style={{ color: '#0f172a', margin: '0 0 4px', fontSize: 13.5 }}>2. Candidate Privacy & Data Isolation</h4>
              <p style={{ margin: '0 0 12px' }}>Your target applications and evidence are strictly compartmentalized per company. Data is never shared or cross-sold.</p>
              <h4 style={{ color: '#0f172a', margin: '0 0 4px', fontSize: 13.5 }}>3. Human-Led Hiring Decisions</h4>
              <p style={{ margin: 0 }}>GenuAI guarantees zero automatic AI rejections. Final hiring assessments remain entirely with human company leaders.</p>
            </div>
            <button
              type="button"
              onClick={() => { setAgreedTerms(true); setShowTermsModal(false); }}
              style={{
                width: '100%',
                height: 44,
                borderRadius: 10,
                border: 'none',
                background: 'linear-gradient(135deg, #946a0a 0%, #a87a0e 100%)',
                color: '#ffffff',
                fontSize: 13.5,
                fontWeight: 800,
                fontFamily: 'inherit',
                cursor: 'pointer',
                marginTop: 18,
                boxShadow: '0 3px 12px rgba(184, 134, 11, 0.25)',
              }}
            >
              I Understand & Agree
            </button>
          </div>
        </div>
      )}

      <Script src="https://accounts.google.com/gsi/client" strategy="lazyOnload" />

      <style>{`
        @keyframes auth-spin { to { transform: rotate(360deg); } }
        .auth-input:focus {
          outline: none;
          border-color: #b8860b !important;
          background: #ffffff !important;
          box-shadow: 0 0 0 3px rgba(184, 134, 11, 0.18) !important;
        }
      `}</style>
    </div>
  );
}

// ─── Inline styles ───
const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 11.5,
  fontWeight: 700,
  color: '#374151',
  marginBottom: 5,
  letterSpacing: '0.1px',
};

const inputWrapStyle: React.CSSProperties = {
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
};

const iconStyle: React.CSSProperties = {
  position: 'absolute',
  left: 13,
  color: '#94a3b8',
  pointerEvents: 'none',
  zIndex: 1,
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  height: 44,
  padding: '0 14px 0 36px',
  fontSize: 13,
  color: '#0f172a',
  background: '#f8f7f5',
  border: '1.5px solid #e8e4db',
  borderRadius: 10,
  outline: 'none',
  boxSizing: 'border-box',
  transition: 'all 0.18s ease',
  fontFamily: 'inherit',
};

const modalBackdropStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(15,23,42,0.6)',
  backdropFilter: 'blur(4px)',
  zIndex: 200,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 20,
};

const modalStyle: React.CSSProperties = {
  background: '#ffffff',
  borderRadius: 18,
  padding: '26px',
  width: '100%',
  maxWidth: 420,
  boxShadow: '0 24px 60px rgba(0,0,0,0.18)',
};

const modalHeaderStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginBottom: 12,
};

const modalCloseStyle: React.CSSProperties = {
  background: '#f1f5f9',
  border: 'none',
  borderRadius: 8,
  cursor: 'pointer',
  padding: 6,
  display: 'flex',
  alignItems: 'center',
  color: '#64748b',
};
