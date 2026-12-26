import axios from 'axios';
import { getApiBaseUrl, validateFrontendEnv } from './env';

if (typeof window !== 'undefined') {
  const envCheck = validateFrontendEnv();
  if (!envCheck.ok) {
    envCheck.warnings.forEach((w) => console.warn('[GenuAI Env]', w));
  }
}

const API_BASE = getApiBaseUrl();

const MUTATING_METHODS = new Set(['post', 'put', 'patch', 'delete']);
const CSRF_COOKIE_NAME = 'genuai_csrf';

let memoryCsrfToken: string | null = null;

export function setCsrfToken(token: string | null | undefined) {
  memoryCsrfToken = typeof token === 'string' && token.trim() ? token.trim() : null;
}

function readCookieValue(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key !== name) continue;
    const raw = part.slice(idx + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

export function getCsrfToken(): string | null {
  return memoryCsrfToken || readCookieValue(CSRF_COOKIE_NAME);
}

const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    'X-Auth-Transport': 'cookie',
    'X-Requested-With': 'XMLHttpRequest',
  },
  // Render Free Tier services can take 30-50 seconds to spin up from cold sleep.
  // Set timeout to 60000ms (60 seconds) so login and auth calls do not prematurely abort.
  timeout: 60000,
});

// Attach CSRF token on state-changing requests (session JWT rides in HttpOnly cookie)
api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const method = String(config.method || 'get').toLowerCase();
    if (MUTATING_METHODS.has(method)) {
      const csrf = getCsrfToken();
      if (csrf) {
        config.headers['X-CSRF-Token'] = csrf;
      }
    }
  }
  return config;
});

// Capture refreshed CSRF tokens, retry transient overloads, and handle 401 cleanly
api.interceptors.response.use(
  (res) => {
    if (typeof res.data?.csrfToken === 'string' && res.data.csrfToken) {
      setCsrfToken(res.data.csrfToken);
    }
    return res;
  },
  async (error) => {
    const config = error.config;

    // Retry temporary overloads or cold-start timeouts once
    const isTimeout = error.code === 'ECONNABORTED' || String(error.message || '').includes('timeout');
    const isOverload = error.response?.status === 429 || error.response?.status === 503;

    if (config && (isOverload || isTimeout)) {
      config._retryCount = config._retryCount || 0;
      const maxRetries = isTimeout ? 1 : 3;
      if (config._retryCount < maxRetries) {
        config._retryCount += 1;
        const delay = isTimeout ? 2000 : Math.min(1000 * 2 ** config._retryCount, 8000);
        await new Promise((resolve) => setTimeout(resolve, delay));
        return api(config);
      }
    }

    // Attach user-friendly message for timeout
    if (isTimeout) {
      error.message = 'The server is taking longer than usual to respond (it may be waking up from cold sleep). Please retry in a moment.';
    }

    const requestUrl = String(config?.url || '');
    const isSilentAuthCheck =
      requestUrl.includes('/auth/login') ||
      requestUrl.includes('/auth/register') ||
      requestUrl.includes('/auth/logout') ||
      requestUrl.includes('/auth/me') ||
      requestUrl.includes('/auth/csrf');

    if (
      error.response?.status === 401 &&
      typeof window !== 'undefined' &&
      !isSilentAuthCheck &&
      !window.location.pathname.startsWith('/login') &&
      !window.location.pathname.startsWith('/register') &&
      window.location.pathname !== '/'
    ) {
      setCsrfToken(null);
      localStorage.removeItem('genuai_user');
      localStorage.removeItem('genuai_company');
      window.location.replace('/login');
    }
    return Promise.reject(error);
  }
);

export default api;
