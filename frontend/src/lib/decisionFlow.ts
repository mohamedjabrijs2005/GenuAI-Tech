// Mirror of backend/src/config/decisionFlow.js. Keep the two tables identical.
const NEXT: Record<string, string[]> = {
  PENDING_REVIEW: ['SHORTLISTED', 'REQUEST_MORE_EVIDENCE', 'ON_HOLD', 'REJECTED'],
  REQUEST_MORE_EVIDENCE: ['SHORTLISTED', 'ON_HOLD', 'REJECTED'],
  ON_HOLD: ['SHORTLISTED', 'REJECTED'],
  SHORTLISTED: ['INTERVIEW_SCHEDULED', 'ON_HOLD', 'REJECTED'],
  INTERVIEW_SCHEDULED: ['INTERVIEWED', 'REJECTED'],
  INTERVIEWED: ['OFFERED', 'REJECTED'],
  OFFERED: ['HIRED', 'REJECTED'],
  HIRED: [],
  REJECTED: [],
};

export function normalizeState(value?: string | null): string {
  const v = String(value || '').toUpperCase();
  if (NEXT[v] !== undefined) return v;
  if (v === 'JOINED') return 'HIRED';
  return 'PENDING_REVIEW';
}

export function allowedNext(current?: string | null): string[] {
  return NEXT[normalizeState(current)] || [];
}
