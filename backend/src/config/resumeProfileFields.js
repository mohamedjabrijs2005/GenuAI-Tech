'use strict';

/**
 * Pure helpers (no I/O) that turn resume text into profile fields.
 * Every helper returns null or an empty value when it cannot find something,
 * so the caller never writes a guess into the profile.
 */

const SECTION_STOP = /^(experience|work history|employment|professional experience|education|skills|projects|certifications?|languages|awards|interests|references|achievements)\b/i;

function cleanUrl(url) {
  const trimmed = url.replace(/[)>\].,;]+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/** Phone: a run of 10–13 digits, optionally with +, spaces, dashes, brackets, or dots. */
function extractPhone(text) {
  const candidates = String(text || '').match(/\+?\d[\d\s().-]{7,20}\d/g) || [];
  for (const raw of candidates) {
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 13) {
      return (raw.trim().startsWith('+') ? '+' : '') + digits;
    }
  }
  return null;
}

function extractLinks(text) {
  const source = String(text || '');
  const github = source.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9_.-]+/i);
  const linkedin = source.match(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+/i);
  const portfolioCandidates = source.match(/https?:\/\/[^\s)>\]]+/gi) || [];
  const portfolio = portfolioCandidates.find((u) => !/github\.com|linkedin\.com/i.test(u)) || null;
  return {
    github_url: github ? cleanUrl(github[0]) : null,
    linkedin_url: linkedin ? cleanUrl(linkedin[0]) : null,
    portfolio_url: portfolio ? cleanUrl(portfolio) : null,
  };
}

/** Summary / Profile / Objective section text, joined into one paragraph. */
function extractSummary(lines) {
  const heading = /^(professional\s+)?(summary|profile|objective|career objective|about me)\s*:?$/i;
  const out = [];
  let active = false;
  for (const raw of lines || []) {
    const line = String(raw || '').trim();
    if (!line) continue;
    if (heading.test(line)) { active = true; continue; }
    if (active) {
      if (line.length < 40 && SECTION_STOP.test(line)) break;
      out.push(line);
    }
  }
  const text = out.join(' ').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 600) : null;
}

/** Languages under a "Languages" heading or on a "Languages: ..." line. */
function extractLanguages(lines) {
  const found = new Map();
  let active = false;
  const addItems = (chunk) => {
    for (const token of chunk.split(/[,|•;·/]+/)) {
      const c = token.trim();
      if (c.length >= 2 && c.length <= 30 && !found.has(c.toLowerCase())) found.set(c.toLowerCase(), c);
    }
  };
  for (const raw of lines || []) {
    const line = String(raw || '').trim();
    if (!line) continue;
    if (/^languages?\s*:?$/i.test(line)) { active = true; continue; }
    const inline = line.match(/^languages?\s*:\s*(.+)$/i);
    if (inline) { addItems(inline[1]); active = false; continue; }
    if (active) {
      if (line.length < 40 && SECTION_STOP.test(line)) { active = false; continue; }
      addItems(line.replace(/^[-•*·▪●►]+\s*/, ''));
    }
  }
  return Array.from(found.values()).slice(0, 10);
}

const DATE_TAIL = /\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?(?:\s*[-–]\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?)?\s*\d{4}.*$/i;

/**
 * Work-history entries → profile employment entries.
 * A line with a separator (" – ", " | ") or a date period starts a new job;
 * other lines are treated as that job's description.
 */
function toEmploymentEntries(items) {
  const jobs = [];
  for (const item of items || []) {
    const raw = String(item.raw || item.title || '').trim();
    if (!raw) continue;
    const isHeader = /\s[–—-]\s|\s\|\s/.test(raw) || (item.period && raw.length <= 90) || jobs.length === 0;
    if (isHeader) {
      const parts = raw.split(/\s[–—-]\s|\s\|\s/);
      jobs.push({
        role: (parts[0] || raw).trim().slice(0, 120),
        company: (parts[1] || '').replace(DATE_TAIL, '').trim().slice(0, 120),
        duration: item.period || '',
        description: '',
      });
    } else {
      const last = jobs[jobs.length - 1];
      last.description = [last.description, raw].filter(Boolean).join(' ').slice(0, 600);
    }
  }
  return jobs.slice(0, 10);
}

module.exports = { extractPhone, extractLinks, extractSummary, extractLanguages, toEmploymentEntries };
