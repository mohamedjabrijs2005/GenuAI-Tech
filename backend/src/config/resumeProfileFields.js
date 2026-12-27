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

const DEGREE_WORDS = /\b(b\.?\s?e\.?|b\.?\s?sc\.?|b\.?\s?tech|b\.?\s?com|m\.?\s?e\.?|m\.?\s?sc\.?|m\.?\s?tech|mba|bachelor|master|diploma|sslc|hsc|higher secondary|secondary school|high school|certificate|degree)\b/i;
const INSTITUTION_WORDS = /\b(institute|university|college|school|academy|polytechnic)\b/i;
const YEAR_RANGE = /(19|20)\d{2}\s*[-–—]+\s*((19|20)\d{2}|present|current)|(19|20)\d{2}/i;

/**
 * Education entries: { degree, institution, year }.
 * - An institution-only line attaches to the entry above it, instead of becoming a new degree.
 * - "Degree – Institution" splits into two fields.
 * - Duplicates (same degree and institution) appear once.
 */
function buildEducationEntries(lines) {
  const entries = [];
  const seen = new Set();
  const push = (entry) => {
    const key = `${entry.degree.toLowerCase()}|${entry.institution.toLowerCase()}`;
    if (!entry.degree && !entry.institution) return;
    if (seen.has(key)) return;
    seen.add(key);
    entries.push(entry);
  };

  for (const raw of lines || []) {
    const line = String(raw || '').trim();
    if (!line) continue;
    const hasDegree = DEGREE_WORDS.test(line);
    const hasInstitution = INSTITUTION_WORDS.test(line);
    if (!hasDegree && !hasInstitution) continue;

    const yearMatch = line.match(YEAR_RANGE);
    const year = yearMatch ? yearMatch[0].replace(/\s+/g, '') : '';
    let text = line.replace(YEAR_RANGE, '').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim();
    text = text.replace(/^[-–—•|\s]+|[-–—•|\s]+$/g, '');

    // Institution-only line: attach to the previous entry that has no institution yet.
    if (!hasDegree && hasInstitution) {
      const last = entries[entries.length - 1];
      if (last && !last.institution) {
        last.institution = text;
      } else {
        push({ degree: '', institution: text, year });
      }
      continue;
    }

    // "Degree – Institution" on one line
    const parts = text.split(/\s[–—-]\s|\s\|\s/).map((p) => p.trim()).filter(Boolean);
    let degree = parts[0] || text;
    let institution = '';
    const instIdx = parts.findIndex((p, i) => i > 0 && INSTITUTION_WORDS.test(p));
    if (instIdx > 0) {
      // Inside the institution part, keep only the segment that names the institution.
      const segments = parts[instIdx].split(/,\s*/).map((x) => x.trim()).filter(Boolean);
      const instSeg = segments.find((x) => INSTITUTION_WORDS.test(x)) || parts[instIdx];
      const extra = segments.filter((x) => x !== instSeg);
      institution = instSeg;
      degree = [parts[0], ...parts.slice(1, instIdx), ...extra].filter(Boolean).join(' – ');
    }
    push({ degree: degree.slice(0, 160), institution: institution.slice(0, 160), year });
  }
  return entries.slice(0, 10);
}

module.exports = { extractPhone, extractLinks, extractSummary, extractLanguages, toEmploymentEntries, buildEducationEntries };
