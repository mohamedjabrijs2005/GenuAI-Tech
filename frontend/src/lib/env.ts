/**
 * Frontend environment configuration & shared API URL resolvers.
 */
export const frontendEnv = {
  apiUrl: (process.env.NEXT_PUBLIC_API_URL || '').trim(),
  googleClientId: (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '').trim(),
  backendUrl: (process.env.BACKEND_URL || process.env.GENUAI_BACKEND_URL || '').trim(),
  nodeEnv: process.env.NODE_ENV || 'development',
};

/**
 * Resolve the backend origin (without /api) for server-side Next.js rewrites.
 * Never falls back to a hardcoded production domain.
 */
export function getBackendOrigin(): string {
  const configuredOrigin = (process.env.BACKEND_URL || process.env.GENUAI_BACKEND_URL || '').trim();
  if (configuredOrigin) {
    return configuredOrigin.replace(/\/+$/, '');
  }
  const publicApiUrl = (process.env.NEXT_PUBLIC_API_URL || '').trim();
  if (publicApiUrl) {
    return publicApiUrl.replace(/\/api\/?$/, '').replace(/\/+$/, '');
  }
  if (process.env.NODE_ENV !== 'production') {
    return 'http://127.0.0.1:4000';
  }
  return '';
}

/**
 * Single shared resolver for frontend API base URL across api.ts and OAuth redirects.
 */
export function getApiBaseUrl(): string {
  const configuredUrl = (process.env.NEXT_PUBLIC_API_URL || '').trim();
  if (configuredUrl) {
    return configuredUrl.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined') {
    return '/api';
  }
  const backendOrigin = (process.env.BACKEND_URL || process.env.GENUAI_BACKEND_URL || '').trim();
  if (backendOrigin) {
    return `${backendOrigin.replace(/\/+$/, '')}/api`;
  }
  return '/api';
}

export function validateFrontendEnv() {
  const warnings: string[] = [];
  if (frontendEnv.nodeEnv === 'production' && !frontendEnv.apiUrl && !frontendEnv.backendUrl) {
    warnings.push('Neither NEXT_PUBLIC_API_URL nor BACKEND_URL/GENUAI_BACKEND_URL is set; API calls require environment configuration.');
  }
  if (frontendEnv.apiUrl) {
    try {
      new URL(frontendEnv.apiUrl);
    } catch {
      warnings.push(`NEXT_PUBLIC_API_URL "${frontendEnv.apiUrl}" is not a valid URL.`);
    }
  }
  return {
    ok: warnings.length === 0,
    warnings,
    ...frontendEnv,
  };
}
