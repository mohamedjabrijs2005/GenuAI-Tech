'use strict';

/**
 * SSRF-safe evidence link inspector (pure parsing + opt-in live metadata probe).
 *
 * Integrity rule: this helper produces non-accusatory review signals ONLY.
 * It never auto-verifies or auto-rejects candidate evidence.
 */

const BLOCKED_HOSTNAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);

function isPrivateOrLocalHostname(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) return true;

  // Reject decimal/hex IP literals or private IPv4 ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  }

  // Reject IPv6 literals pointing to loopback/link-local/ULA
  if (host.startsWith('[') && host.endsWith(']')) {
    const inner = host.slice(1, -1);
    if (inner === '::1' || inner.startsWith('fc') || inner.startsWith('fd') || inner.startsWith('fe80')) {
      return true;
    }
  }

  return false;
}

function validateEvidenceUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, reason: 'No URL provided.' };
  }
  const trimmed = rawUrl.trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Malformed URL.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: `Unsupported protocol (${parsed.protocol}). Only http and https are allowed.` };
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return { valid: false, reason: 'Private, loopback, or internal hostnames are not permitted.' };
  }
  return { valid: true, url: parsed };
}

function parseGitHubRepoUrl(urlObj) {
  if (!urlObj) return null;
  const host = String(urlObj.hostname || '').toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') return null;
  const segments = urlObj.pathname.split('/').filter(Boolean);
  if (segments.length < 2) return null;
  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  if (!owner || !repo || !/^[a-zA-Z0-9_.-]+$/.test(owner) || !/^[a-zA-Z0-9_.-]+$/.test(repo)) {
    return null;
  }
  return { owner, repo, apiUrl: `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}` };
}

function buildEvidenceSignals({ url, evidenceType, isHttps, githubRepo = null }) {
  const signals = [];
  const type = String(evidenceType || '').toUpperCase();

  if (type === 'SELF_CLAIM' || type === 'RESUME_MENTION') {
    signals.push({
      code: 'NON_VERIFIABLE_SOURCE',
      severity: 'review',
      message: 'Self-claims and resume mentions cannot establish verified ownership on their own.',
    });
  }

  if (!url) {
    signals.push({
      code: 'MISSING_EXTERNAL_LINK',
      severity: 'info',
      message: 'No external link was provided; reviewer should inspect attached material manually.',
    });
    return { signals, safeToInspect: false, githubRepo: null };
  }

  if (!isHttps) {
    signals.push({
      code: 'INSECURE_HTTP_LINK',
      severity: 'info',
      message: 'Link uses HTTP instead of HTTPS. Verify authenticity before relying on it.',
    });
  }

  if (githubRepo) {
    signals.push({
      code: 'GITHUB_REPO_DETECTED',
      severity: 'positive',
      message: `Public repository target detected (${githubRepo.owner}/${githubRepo.repo}). Confirm candidate commit authorship during review.`,
    });
  }

  return {
    signals,
    safeToInspect: true,
    githubRepo,
  };
}

/**
 * Inspect an evidence item's external URL synchronously (zero outbound I/O by default).
 * Optionally probes public GitHub metadata when options.probeGitHub === true.
 */
async function inspectEvidenceLink({ url, evidenceType }, options = {}) {
  const checked = validateEvidenceUrl(url);
  if (!checked.valid) {
    return {
      urlProvided: Boolean(url),
      safeToInspect: false,
      reason: checked.reason,
      githubRepo: null,
      signals: url
        ? [{ code: 'UNSAFE_OR_INVALID_URL', severity: 'review', message: checked.reason }]
        : buildEvidenceSignals({ url: null, evidenceType, isHttps: false }).signals,
      note: 'Automated signals support human review only and never decide acceptance or rejection.',
    };
  }

  const parsed = checked.url;
  const githubRepo = parseGitHubRepoUrl(parsed);
  const base = buildEvidenceSignals({
    url: parsed.toString(),
    evidenceType,
    isHttps: parsed.protocol === 'https:',
    githubRepo,
  });

  let githubMetadata = null;
  if (options.probeGitHub && githubRepo && typeof options.fetchFn === 'function') {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs || 4000);
      try {
        const resp = await options.fetchFn(githubRepo.apiUrl, {
          headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'GenuAI-Evidence-Inspector' },
          signal: controller.signal,
        });
        if (resp.ok) {
          const data = await resp.json();
          githubMetadata = {
            fullName: data.full_name || `${githubRepo.owner}/${githubRepo.repo}`,
            isFork: Boolean(data.fork),
            language: data.language || null,
            stars: Number.isFinite(Number(data.stargazers_count)) ? Number(data.stargazers_count) : 0,
            pushedAt: data.pushed_at || null,
          };
          if (githubMetadata.isFork) {
            base.signals.push({
              code: 'REPOSITORY_IS_FORK',
              severity: 'review',
              message: 'This repository is a fork. Ask the reviewer to inspect original commits by the candidate.',
            });
          }
        } else {
          base.signals.push({
            code: 'REPOSITORY_NOT_PUBLICLY_ACCESSIBLE',
            severity: 'review',
            message: `GitHub metadata check returned HTTP ${resp.status}. The repo may be private, renamed, or rate-limited.`,
          });
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      base.signals.push({
        code: 'LIVE_CHECK_UNAVAILABLE',
        severity: 'info',
        message: 'Could not reach GitHub right now; review the link manually.',
      });
    }
  }

  return {
    urlProvided: true,
    safeToInspect: true,
    normalizedUrl: parsed.toString(),
    hostname: parsed.hostname,
    isHttps: parsed.protocol === 'https:',
    githubRepo,
    githubMetadata,
    signals: base.signals,
    note: 'Automated signals support human review only and never decide acceptance or rejection.',
  };
}

module.exports = {
  isPrivateOrLocalHostname,
  validateEvidenceUrl,
  parseGitHubRepoUrl,
  inspectEvidenceLink,
};
