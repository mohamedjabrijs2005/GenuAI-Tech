'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  User, CheckCircle2, Clock, ArrowLeft, Briefcase, Award,
  ChevronRight, AlertCircle, Mail, Phone, MapPin, ShieldCheck,
  XCircle, ExternalLink, Lock,
} from 'lucide-react';
import api from '@/lib/api';
import { SkillProofBadge, SkillProofItem } from '@/components/features/SkillProofBadge';
import {
  CandidateSkillProfileItem,
  CandidateSkillProfileSummary,
  formatLabel,
  isSafeDisplayUrl,
} from '@/lib/skillProof';
import toast from 'react-hot-toast';
import { useRealtimeEvent } from '@/contexts/RealtimeContext';

const VERIFICATION_METHOD_OPTIONS = [
  { value: 'GITHUB_HISTORY_REVIEW', label: 'GitHub History Review' },
  { value: 'PROJECT_DEMO', label: 'Live Project Demo' },
  { value: 'PORTFOLIO_REVIEW', label: 'Portfolio / Project Review' },
  { value: 'CODE_REVIEW', label: 'Technical Task / Code Review' },
  { value: 'CREDENTIAL_CHECK', label: 'Credential Check' },
  { value: 'EMPLOYER_REFERENCE', label: 'Employer Reference' },
  { value: 'PRACTICAL_ASSESSMENT', label: 'Practical Assessment' },
  { value: 'MANUAL_REVIEWER', label: 'Manual Reviewer Verification' },
];

export default function CandidateDetailPage() {
  const params = useParams();
  const router = useRouter();
  const candidateRouteId = params?.id as string;

  const [candidate, setCandidate] = useState<any>(null);
  const [skillProof, setSkillProof] = useState<SkillProofItem[]>([]);
  const [evidence, setEvidence] = useState<any[]>([]);
  const [skillProfile, setSkillProfile] = useState<CandidateSkillProfileItem[]>([]);
  const [profileSummary, setProfileSummary] = useState<CandidateSkillProfileSummary | null>(null);
  const [proofLoading, setProofLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Inline reviewer decision state
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [selectedMethod, setSelectedMethod] = useState('PORTFOLIO_REVIEW');

  const loadData = useCallback(async () => {
    if (!candidateRouteId) return;
    setLoading(true);
    try {
      const res = await api.get(`/candidates/${candidateRouteId}`);
      const app = res.data?.application || res.data?.candidate || res.data;
      setCandidate(app);
      setSkillProof(res.data?.skillProof || []);
      setEvidence(res.data?.evidence || []);

      const targetId = res.data?.targetId || app?.target_id || app?.targets?.[0]?.id;
      const realCandidateId = app?.candidate_id;

      setProofLoading(true);
      await Promise.all([
        targetId && !res.data?.skillProof?.length
          ? api.get(`/company/skill-claims/targets/${targetId}/proof`)
              .then((proofRes) => setSkillProof(Array.isArray(proofRes.data?.skills) ? proofRes.data.skills : []))
              .catch(() => {})
          : Promise.resolve(),
        realCandidateId
          ? api.get(`/company/skill-claims/candidates/${realCandidateId}/profile`)
              .then((profRes) => {
                setSkillProfile(Array.isArray(profRes.data?.skills) ? profRes.data.skills : []);
                if (profRes.data?.summary) setProfileSummary(profRes.data.summary);
              })
              .catch(() => {
                setSkillProfile([]);
                setProfileSummary(null);
              })
          : Promise.resolve(),
      ]);
      setProofLoading(false);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to load candidate');
    } finally {
      setLoading(false);
    }
  }, [candidateRouteId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useRealtimeEvent('evidence:updated', () => {
    loadData();
  });
  useRealtimeEvent('appeal:updated', () => {
    loadData();
  });

  const handleVerifyDecision = async (evidenceId: string, decision: 'ACCEPTED' | 'REJECTED') => {
    if (decision === 'REJECTED' && !rejectReason.trim()) {
      toast.error('Please enter a rejection reason before rejecting evidence.');
      return;
    }
    setReviewingId(evidenceId);
    try {
      await api.post(`/company/skill-claims/evidence/${evidenceId}/verify`, {
        decision,
        verificationMethod: decision === 'ACCEPTED' ? selectedMethod : undefined,
        reviewerNote: decision === 'REJECTED' ? rejectReason.trim() : 'Reviewed and accepted by authorized reviewer.',
      });
      toast.success(decision === 'ACCEPTED' ? 'Evidence verified and accepted.' : 'Evidence rejected with reason recorded.');
      setRejectingId(null);
      setRejectReason('');
      await loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to record verification decision.');
    } finally {
      setReviewingId(null);
    }
  };

  if (loading) return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 300 }}>
      <div className="spinner" />
    </div>
  );

  if (error || !candidate) return (
    <div style={{ padding: 32, textAlign: 'center' }}>
      <AlertCircle size={36} style={{ color: '#dc2626', marginBottom: 12 }} />
      <p style={{ color: '#dc2626', marginBottom: 16 }}>{error || 'Candidate not found'}</p>
      <button className="btn btn-secondary" onClick={() => router.back()}>
        <ArrowLeft size={14} /> Go Back
      </button>
    </div>
  );

  const statusColor: Record<string, string> = {
    ACTIVE: '#059669', WITHDRAWN: '#dc2626', CLOSED: '#64748b',
  };

  const needsVerification = skillProfile.filter((s) => s.needsVerification);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 960, margin: '0 auto' }}>
      <div>
        <button className="btn btn-ghost" onClick={() => router.back()} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <ArrowLeft size={14} /> Back to Candidates
        </button>
      </div>

      {/* Header Card */}
      <div className="card" style={{ padding: '24px 28px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 20, flexWrap: 'wrap' }}>
          <div style={{
            width: 56, height: 56, borderRadius: '50%', background: '#1e3a5f',
            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <User size={26} style={{ color: '#fff' }} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ fontSize: 20, fontWeight: 800, margin: '0 0 4px', color: 'var(--text-primary)', wordBreak: 'break-word' }}>
              {candidate.first_name ? `${candidate.first_name} ${candidate.last_name || ''}`.trim() : candidate.name || 'Candidate'}
            </h1>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 13, color: 'var(--text-secondary)' }}>
              {candidate.email && <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Mail size={13} />{candidate.email}</span>}
              {candidate.phone && <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Phone size={13} />{candidate.phone}</span>}
              {candidate.location && <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><MapPin size={13} />{candidate.location}</span>}
            </div>
          </div>
          <span style={{
            padding: '4px 12px', borderRadius: 20, fontSize: 12, fontWeight: 700,
            background: '#f0fdf4', color: statusColor[candidate.status] || '#64748b',
            border: `1px solid ${statusColor[candidate.status] || '#e2e8f0'}`,
            whiteSpace: 'nowrap',
          }}>
            {candidate.status || 'Active'}
          </span>
        </div>
      </div>

      {/* Authorized Company Skill Verification Overview */}
      {profileSummary && (
        <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 style={{ fontSize: 15, fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                Skill Verification Overview
              </h2>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '3px 0 0', display: 'flex', alignItems: 'center', gap: 5 }}>
                <Lock size={12} /> Showing authorized shared evidence only. Private candidate evidence is excluded.
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <label htmlFor="verify-method" style={{ color: '#475569', fontWeight: 600 }}>Accept Method:</label>
              <select
                id="verify-method"
                className="input-field"
                value={selectedMethod}
                onChange={(e) => setSelectedMethod(e.target.value)}
                style={{ padding: '4px 8px', fontSize: 12, minHeight: 32 }}
              >
                {VERIFICATION_METHOD_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
            {[
              { label: 'Verified', value: profileSummary.verified, color: '#047857', bg: '#ecfdf5', border: '#a7f3d0', icon: ShieldCheck },
              { label: 'Assessed', value: profileSummary.assessed, color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe', icon: CheckCircle2 },
              { label: 'Claimed', value: profileSummary.claimed, color: '#b45309', bg: '#fffbeb', border: '#fde68a', icon: Clock },
              { label: 'Rejected', value: profileSummary.rejected, color: '#be123c', bg: '#fff1f2', border: '#fecdd3', icon: XCircle },
              { label: 'Needs Verification', value: needsVerification.length, color: '#475569', bg: '#f8fafc', border: '#cbd5e1', icon: AlertCircle },
            ].map((stat) => {
              const Icon = stat.icon;
              return (
                <div key={stat.label} style={{ padding: '10px 12px', borderRadius: 10, background: stat.bg, border: `1px solid ${stat.border}` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color: stat.color }}>
                    <Icon size={12} /> {stat.label}
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 800, color: stat.color, marginTop: 2 }}>{stat.value}</div>
                </div>
              );
            })}
          </div>

          {skillProfile.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {skillProfile.map((skill) => (
                <div key={skill.skillKey} style={{ padding: '14px 16px', borderRadius: 10, border: '1px solid var(--border)', background: '#ffffff', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div>
                      <span style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-primary)' }}>{skill.skillName}</span>
                      <span style={{ marginLeft: 8, fontSize: 11, color: '#64748b' }}>{skill.category}</span>
                      <span style={{ marginLeft: 8, fontSize: 11, color: '#64748b' }}>Source: {formatLabel(skill.source)}</span>
                    </div>
                    <SkillProofBadge
                      item={{
                        skillName: skill.skillName,
                        proofLevel: skill.verificationStatus.toLowerCase(),
                        status: skill.verificationStatus === 'VERIFIED' ? 'meets' : skill.verificationStatus === 'REJECTED' ? 'rejected' : 'partial',
                      }}
                    />
                  </div>

                  {/* Separate proof dimensions */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8, fontSize: 12 }}>
                    <div style={{ padding: '8px 10px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                      <strong style={{ color: '#334155', fontSize: 11, textTransform: 'uppercase' }}>Assessment Performance</strong>
                      <div style={{ marginTop: 3, color: '#0f172a' }}>
                        {skill.assessmentPerformance?.score !== null
                          ? `${skill.assessmentPerformance.score}% (${skill.assessmentPerformance.passed ? 'Passed' : 'Partial'})${skill.assessmentPerformance.attemptId ? ` · Attempt ${skill.assessmentPerformance.attemptId}` : ''}`
                          : 'Not assessed'}
                      </div>
                    </div>
                    <div style={{ padding: '8px 10px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                      <strong style={{ color: '#334155', fontSize: 11, textTransform: 'uppercase' }}>Project Ownership</strong>
                      <div style={{ marginTop: 3, color: '#0f172a' }}>
                        {formatLabel(skill.projectOwnership?.status || 'NOT_VERIFIED')}
                        {skill.projectOwnership?.verificationMethod ? ` · ${formatLabel(skill.projectOwnership.verificationMethod)}` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Authorized shared evidence items + inline review actions */}
                  {skill.supportingEvidence.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {skill.supportingEvidence.map((ev) => (
                        <div key={ev.id} style={{ padding: '8px 10px', borderRadius: 8, background: '#fafaf9', border: '1px solid var(--border)', fontSize: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <strong>{ev.title}</strong>
                              <span style={{ color: '#64748b' }}>{formatLabel(ev.evidenceType)}</span>
                              <span style={{ fontWeight: 700, color: ev.reviewStatus === 'ACCEPTED' ? '#047857' : ev.reviewStatus === 'REJECTED' ? '#be123c' : '#b45309' }}>
                                {formatLabel(ev.reviewStatus)}
                              </span>
                              {ev.reviewerName && <span style={{ color: '#64748b' }}>by {ev.reviewerName}</span>}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              {isSafeDisplayUrl(ev.externalUrl) && (
                                <a href={ev.externalUrl!} target="_blank" rel="noopener noreferrer" style={{ color: '#1d4ed8', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 3, textDecoration: 'none' }}>
                                  Open <ExternalLink size={11} />
                                </a>
                              )}
                              {['SUBMITTED', 'UNDER_REVIEW', 'MORE_INFORMATION_REQUESTED'].includes(ev.reviewStatus) && (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-xs"
                                    disabled={reviewingId === ev.id}
                                    onClick={() => handleVerifyDecision(ev.id, 'ACCEPTED')}
                                    style={{ fontSize: 11, padding: '3px 8px' }}
                                  >
                                    Accept &amp; Verify
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-xs"
                                    disabled={reviewingId === ev.id}
                                    onClick={() => { setRejectingId(ev.id); setRejectReason(''); }}
                                    style={{ fontSize: 11, padding: '3px 8px', color: '#be123c' }}
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Review signals (never accusations) */}
                          {(ev.integritySignals || []).length > 0 && (
                            <div style={{ fontSize: 11.5, color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, padding: '5px 8px' }}>
                              Review signal: {ev.integritySignals!.map((sig) => sig.message).join(' ')}
                            </div>
                          )}

                          {/* Inline reject reason form */}
                          {rejectingId === ev.id && (
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                              <input
                                type="text"
                                className="input-field"
                                value={rejectReason}
                                onChange={(e) => setRejectReason(e.target.value)}
                                placeholder="Required reason for rejection..."
                                style={{ flex: 1, minWidth: 200, fontSize: 12, padding: '4px 8px' }}
                              />
                              <button
                                type="button"
                                className="btn btn-primary btn-xs"
                                disabled={reviewingId === ev.id}
                                onClick={() => handleVerifyDecision(ev.id, 'REJECTED')}
                                style={{ background: '#be123c', borderColor: '#be123c', fontSize: 11 }}
                              >
                                Confirm Reject
                              </button>
                              <button type="button" className="btn btn-secondary btn-xs" onClick={() => setRejectingId(null)} style={{ fontSize: 11 }}>
                                Cancel
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Targets / Applications */}
      {candidate.targets && candidate.targets.length > 0 && (
        <div className="card" style={{ padding: '20px 24px' }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 14px', color: 'var(--text-primary)' }}>Applications</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {candidate.targets.map((t: any) => (
              <Link
                key={t.id}
                href={`/company/vacancies/${t.vacancy_id}/readiness`}
                style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 16px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface-container-low)', textDecoration: 'none', color: 'inherit' }}
              >
                <Briefcase size={16} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {t.vacancy_title || 'Vacancy'}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Status: {t.target_status || '—'} · Applied {t.created_at ? new Date(t.created_at).toLocaleDateString() : '—'}
                  </div>
                </div>
                <ChevronRight size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Vacancy Requirement Proof Breakdown */}
      {(proofLoading || skillProof.length > 0) && (
        <div className="card" style={{ padding: '20px 24px' }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 14px', color: 'var(--text-primary)' }}>
            Vacancy Requirement Proof (Claimed, Assessed, Verified, Rejected &amp; Gaps)
          </h2>
          {proofLoading ? (
            <div role="status" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Loading skill proof…</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {skillProof.map((sp, idx) => (
                <div key={sp.requirementId || idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '12px 14px', borderRadius: 10, border: '1px solid var(--border)', background: '#fafaf9', flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-primary)' }}>
                      {sp.skillName || sp.skill_name}
                      {sp.importance && (
                        <span style={{ marginLeft: 8, fontSize: 10.5, fontWeight: 700, color: '#64748b' }}>
                          ({sp.importance})
                        </span>
                      )}
                    </div>
                    {sp.reason && (
                      <div style={{ fontSize: 12, color: '#475569', marginTop: 3 }}>{sp.reason}</div>
                    )}
                    <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>
                      Assessment: {sp.assessmentPerformance?.score !== null && sp.assessmentPerformance?.score !== undefined ? `${sp.assessmentPerformance.score}%` : 'Not assessed'} ·
                      {' '}Project Ownership: {formatLabel(sp.projectOwnership?.status || 'NOT_VERIFIED')}
                    </div>
                  </div>
                  <SkillProofBadge item={sp} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Evidence Submitted (Authorized Shared Only) */}
      {evidence.length > 0 && (
        <div className="card" style={{ padding: '20px 24px' }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 14px', color: 'var(--text-primary)' }}>
            Shared Evidence ({evidence.length})
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {evidence.map((ev: any) => (
              <div key={ev.id} style={{ padding: '10px 14px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 13 }}>
                <div style={{ fontWeight: 700 }}>{ev.title || ev.requirement_name}</div>
                <div style={{ fontSize: 12, color: '#64748b' }}>
                  {ev.requirement_name} · Status: {formatLabel(ev.review_status || ev.status || 'SUBMITTED')}
                  {ev.verification_method ? ` · Method: ${formatLabel(ev.verification_method)}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!candidate.targets?.length && !skillProfile.length && skillProof.length === 0 && (
        <div className="card" style={{ padding: 32, textAlign: 'center' }}>
          <Award size={32} style={{ color: 'var(--text-muted)', marginBottom: 10 }} />
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>No skill verification data available for this candidate.</p>
        </div>
      )}
    </div>
  );
}
