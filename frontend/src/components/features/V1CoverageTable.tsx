'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, ShieldCheck, AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import api from '@/lib/api';
import toast from 'react-hot-toast';

interface EvidenceLink {
  id: string;
  title: string;
  url: string;
  reviewStatus: string;
}

interface CoverageSkill {
  requirementId: string | null;
  name: string;
  skillKey: string | null;
  status: 'VERIFIED' | 'PENDING' | 'UNCONFIRMED' | 'CLAIMED' | 'NO_CLAIM' | string;
  evidenceLinks: EvidenceLink[];
  hasEvidence: boolean;
}

interface LiveReview {
  verified: number;
  pending: number;
  gaps: number;
  summary: string;
  label: string;
  reviewed_after_apply: boolean;
}

interface CoverageCandidate {
  targetId: string;
  candidateId: string;
  snapshotId: string | null;
  snapshotCaptured: boolean;
  appliedAt: string | null;
  identityRevealed: boolean;
  candidateLabel: string;
  email?: string | null;
  decision: 'APPLIED' | 'SHORTLISTED' | 'REJECTED' | 'HOLD' | string;
  statusLabel: string;
  decisionReason: string | null;
  decidedAt: string | null;
  totalMustHaves: number;
  verifiedCount: number;
  pendingCount: number;
  gapsCount: number;
  summary: string;
  skills: CoverageSkill[];
  live_review?: LiveReview;
}

function isSafeHttpsUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function statusBadgeStyle(status: string): React.CSSProperties {
  const base: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    fontSize: 11,
    fontWeight: 700,
    padding: '2px 8px',
    borderRadius: 999,
    whiteSpace: 'nowrap',
  };
  switch (String(status).toUpperCase()) {
    case 'VERIFIED':
      return { ...base, background: '#fef3c7', color: '#854d0e', border: '1px solid #d4af37' };
    case 'PENDING':
      return { ...base, background: '#fffbeb', color: '#92400e', border: '1px solid #fcd34d' };
    case 'UNCONFIRMED':
      return { ...base, background: '#fee2e2', color: '#991b1b', border: '1px solid #fca5a5' };
    case 'CLAIMED':
      return { ...base, background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1' };
    default:
      return { ...base, background: '#f8fafc', color: '#64748b', border: '1px solid #e2e8f0' };
  }
}

function decisionBadgeStyle(label: string): React.CSSProperties {
  const base: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    fontSize: 11,
    fontWeight: 700,
    padding: '3px 9px',
    borderRadius: 999,
    whiteSpace: 'nowrap',
  };
  if (label === 'Shortlisted') {
    return { ...base, background: '#fef3c7', color: '#854d0e', border: '1px solid #d4af37' };
  }
  if (label === 'On Hold') {
    return { ...base, background: '#fffbeb', color: '#92400e', border: '1px solid #fcd34d' };
  }
  if (label === 'Rejected') {
    return { ...base, background: '#fee2e2', color: '#991b1b', border: '1px solid #fca5a5' };
  }
  return { ...base, background: '#f8fafc', color: '#334155', border: '1px solid #cbd5e1' };
}

export function V1CoverageTable({ vacancyId }: { vacancyId: string }) {
  const [candidates, setCandidates] = useState<CoverageCandidate[]>([]);
  const [vacancyTitle, setVacancyTitle] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activeDecisionTarget, setActiveDecisionTarget] = useState<string | null>(null);
  const [selectedDecision, setSelectedDecision] = useState<'SHORTLISTED' | 'HOLD' | 'REJECTED'>('SHORTLISTED');
  const [reason, setReason] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  const loadCoverage = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/company/vacancies/${vacancyId}/coverage`);
      const payload = res.data?.data ?? res.data;
      setCandidates(payload?.candidates || []);
      setVacancyTitle(payload?.vacancyTitle || '');
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Could not load candidate coverage.');
    } finally {
      setLoading(false);
    }
  }, [vacancyId]);

  useEffect(() => {
    loadCoverage();
  }, [loadCoverage]);

  const handleSubmitDecision = async (targetId: string) => {
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      toast.error('Please enter a decision reason (at least 5 characters).');
      return;
    }
    setSubmitting(true);
    try {
      await api.post(`/company/vacancies/${vacancyId}/candidates/${targetId}/decision`, {
        decision: selectedDecision,
        reason: trimmed,
      });
      toast.success(`Decision recorded: ${selectedDecision}`);
      setActiveDecisionTarget(null);
      setReason('');
      await loadCoverage();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not record decision.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      className="card"
      style={{
        background: '#ffffff',
        border: '1px solid #e9e0c9',
        borderRadius: 14,
        padding: 20,
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={18} style={{ color: '#b8860b' }} />
            <h2 style={{ fontSize: 16, fontWeight: 800, margin: 0, color: '#0f172a' }}>
              Evidence-Based Coverage {vacancyTitle ? `— ${vacancyTitle}` : ''}
            </h2>
          </div>
          <p style={{ fontSize: 12.5, color: '#64748b', margin: '4px 0 0' }}>
            Ordered by verified must-have skills, then pending evidence awaiting review, then apply time. Resume text alone does not count as covered.
          </p>
        </div>
        <button
          type="button"
          onClick={loadCoverage}
          className="btn btn-secondary btn-sm"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {loading && (
        <div style={{ fontSize: 13, color: '#64748b', padding: '16px 0' }}>
          Loading snapshot-backed coverage…
        </div>
      )}

      {error && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 12, borderRadius: 10, background: '#fef2f2', color: '#991b1b', fontSize: 13 }}>
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {!loading && !error && candidates.length === 0 && (
        <div style={{ fontSize: 13, color: '#64748b', padding: '18px 0' }}>
          No candidates have applied to this vacancy yet.
        </div>
      )}

      {!loading && !error && candidates.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #e9e0c9', textAlign: 'left', color: '#64748b', fontSize: 11.5, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                <th style={{ padding: '10px 12px' }}>Candidate</th>
                <th style={{ padding: '10px 12px' }}>Coverage Summary</th>
                <th style={{ padding: '10px 12px' }}>Must-Have Proof</th>
                <th style={{ padding: '10px 12px' }}>Status</th>
                <th style={{ padding: '10px 12px', textAlign: 'right' }}>Decision</th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((c) => {
                const isEditing = activeDecisionTarget === c.targetId;
                return (
                  <React.Fragment key={c.targetId}>
                    <tr style={{ borderBottom: '1px solid #f1f5f9', verticalAlign: 'top' }}>
                      <td style={{ padding: '12px' }}>
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>{c.candidateLabel}</div>
                        {c.identityRevealed && c.email && (
                          <div style={{ fontSize: 11.5, color: '#64748b' }}>{c.email}</div>
                        )}
                        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                          {c.appliedAt ? `Applied ${new Date(c.appliedAt).toLocaleDateString()}` : 'Applied'}
                          {c.snapshotCaptured ? ' · Snapshot locked' : ''}
                        </div>
                      </td>
                      <td style={{ padding: '12px' }}>
                        <div style={{ fontWeight: 700, color: '#854d0e' }}>{c.summary}</div>
                        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                          Apply-time snapshot (used for ordering)
                        </div>
                        {c.live_review?.reviewed_after_apply && (
                          <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 3 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  padding: '2px 8px',
                                  borderRadius: 999,
                                  background: '#eff6ff',
                                  color: '#1d4ed8',
                                  border: '1px solid #bfdbfe',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {c.live_review.label || 'Reviewed after apply'}
                              </span>
                              <span style={{ fontSize: 12, fontWeight: 600, color: '#1e3a8a' }}>
                                {c.live_review.summary}
                              </span>
                            </div>
                            <span style={{ fontSize: 11, color: '#64748b' }}>
                              Informational only — not used for decision
                            </span>
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '12px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {c.skills.length === 0 && (
                            <span style={{ fontSize: 12, color: '#94a3b8' }}>No must-have skills configured</span>
                          )}
                          {c.skills.map((s, idx) => (
                            <div key={s.requirementId || s.skillKey || idx} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 600, color: '#1e293b' }}>{s.name}</span>
                                <span style={statusBadgeStyle(s.status)}>
                                  {s.status === 'VERIFIED' && <CheckCircle2 size={11} />}
                                  {s.status === 'PENDING' && <Clock size={11} />}
                                  {s.status}
                                </span>
                              </div>
                              {s.evidenceLinks.length > 0 && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                  {s.evidenceLinks
                                    .filter((link) => isSafeHttpsUrl(link.url))
                                    .map((link) => (
                                      <a
                                        key={link.id}
                                        href={link.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 3,
                                          fontSize: 11,
                                          color: '#a16207',
                                          textDecoration: 'underline',
                                        }}
                                      >
                                        {link.title} <ExternalLink size={10} />
                                      </a>
                                    ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </td>
                      <td style={{ padding: '12px' }}>
                        <span style={decisionBadgeStyle(c.statusLabel)}>{c.statusLabel}</span>
                        {c.decisionReason && (
                          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4, maxWidth: 220 }}>
                            {c.decisionReason}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '12px', textAlign: 'right' }}>
                        {c.decision === 'REJECTED' ? (
                          <span style={{ fontSize: 11.5, color: '#94a3b8' }}>Final</span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setActiveDecisionTarget(isEditing ? null : c.targetId);
                              setSelectedDecision(c.decision === 'SHORTLISTED' ? 'HOLD' : 'SHORTLISTED');
                              setReason('');
                            }}
                          >
                            {isEditing ? 'Cancel' : 'Record Decision'}
                          </button>
                        )}
                      </td>
                    </tr>
                    {isEditing && (
                      <tr style={{ background: '#fffdf7', borderBottom: '1px solid #e9e0c9' }}>
                        <td colSpan={5} style={{ padding: '12px 16px' }}>
                          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                            <select
                              value={selectedDecision}
                              onChange={(e) => setSelectedDecision(e.target.value as 'SHORTLISTED' | 'HOLD' | 'REJECTED')}
                              aria-label="Decision"
                              style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #d4af37', background: '#ffffff', fontSize: 13 }}
                            >
                              <option value="SHORTLISTED">Shortlist</option>
                              <option value="HOLD">Hold</option>
                              <option value="REJECTED">Reject</option>
                            </select>
                            <input
                              type="text"
                              value={reason}
                              onChange={(e) => setReason(e.target.value)}
                              placeholder="Required reason (at least 5 characters)…"
                              aria-label="Decision reason"
                              style={{ flex: '1 1 260px', padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                            />
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleSubmitDecision(c.targetId)}
                              className="btn btn-primary btn-sm"
                            >
                              {submitting ? 'Saving…' : 'Save Decision'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
