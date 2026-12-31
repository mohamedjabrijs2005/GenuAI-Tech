'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  CheckCircle2, ShieldCheck, UserCheck,
  XCircle, ExternalLink, Lock, RefreshCw, Scale, ArrowRight,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { DataService, Candidate } from '@/lib/dataService';
import { useRealtimeEvent } from '@/contexts/RealtimeContext';
import {
  CandidateSkillProfileItem,
  CandidateSkillProfileSummary,
  formatLabel,
  isSafeDisplayUrl,
} from '@/lib/skillProof';
import EvidenceSignalBadge from '@/components/features/EvidenceSignalBadge';

interface CompanyAppealRow {
  id: string;
  evidence_id: string;
  candidate_id: string;
  candidate_name?: string;
  candidate_email?: string;
  evidence_title?: string;
  evidence_status?: string;
  reason: string;
  supporting_url?: string | null;
  status: string;
  resolution_note?: string | null;
  created_at: string;
  resolved_at?: string | null;
}

const VERIFICATION_METHOD_OPTIONS = [
  { value: 'GITHUB_HISTORY_REVIEW', label: 'GitHub History Review' },
  { value: 'PROJECT_DEMO', label: 'Live Project Demo' },
  { value: 'PORTFOLIO_REVIEW', label: 'Portfolio / Project Review' },
  { value: 'CODE_REVIEW', label: 'Technical Task / Code Review' },
  { value: 'CREDENTIAL_CHECK', label: 'Credential Check' },
  { value: 'EMPLOYER_REFERENCE', label: 'Employer Reference' },
  { value: 'MANUAL_REVIEWER', label: 'Manual Reviewer Verification' },
];

export default function EvidencePage() {
  const [activeTab, setActiveTab] = useState<'profiles' | 'appeals'>('profiles');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [profileLoading, setProfileLoading] = useState<boolean>(false);
  const [skills, setSkills] = useState<CandidateSkillProfileItem[]>([]);
  const [summary, setSummary] = useState<CandidateSkillProfileSummary | null>(null);
  const [profileError, setProfileError] = useState<string>('');

  // Appeals state
  const [appeals, setAppeals] = useState<CompanyAppealRow[]>([]);
  const [appealsLoading, setAppealsLoading] = useState<boolean>(false);
  const [resolvingAppealId, setResolvingAppealId] = useState<string | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [resolutionMethods, setResolutionMethods] = useState<Record<string, string>>({});

  const loadCandidates = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await DataService.getCandidates();
      setCandidates(data);
      setSelectedCandidateId((prev) => prev || (data[0]?.id ?? ''));
    } catch {
      toast.error('Failed to load candidates');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadProfile = useCallback(async (routeCandidateId: string) => {
    if (!routeCandidateId) return;
    setProfileLoading(true);
    setProfileError('');
    try {
      const appRes = await api.get(`/candidates/${routeCandidateId}`);
      const realCandidateId =
        appRes.data?.application?.candidate_id ||
        appRes.data?.candidate?.candidate_id ||
        appRes.data?.candidate_id ||
        routeCandidateId;
      const profRes = await api.get(`/company/skill-claims/candidates/${realCandidateId}/profile`);
      setSkills(Array.isArray(profRes.data?.skills) ? profRes.data.skills : []);
      setSummary(profRes.data?.summary || null);
    } catch (err: any) {
      setSkills([]);
      setSummary(null);
      setProfileError(err?.response?.data?.error || 'Could not load verified skill profile for this candidate.');
    } finally {
      setProfileLoading(false);
    }
  }, []);

  const loadAppeals = useCallback(async () => {
    setAppealsLoading(true);
    try {
      const res = await api.get('/company/skill-claims/appeals');
      setAppeals(Array.isArray(res.data?.appeals) ? res.data.appeals : []);
    } catch {
      setAppeals([]);
    } finally {
      setAppealsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCandidates();
    loadAppeals();
  }, [loadCandidates, loadAppeals]);

  useEffect(() => {
    if (selectedCandidateId) {
      loadProfile(selectedCandidateId);
    }
  }, [selectedCandidateId, loadProfile]);

  // Real-time refresh when evidence or appeals change
  useRealtimeEvent('evidence:updated', () => {
    if (selectedCandidateId) loadProfile(selectedCandidateId);
    loadAppeals();
  });
  useRealtimeEvent('appeal:updated', () => {
    loadAppeals();
    if (selectedCandidateId) loadProfile(selectedCandidateId);
  });

  const handleResolveAppeal = async (appealId: string, decision: 'UPHELD' | 'REVERSED') => {
    const note = (resolutionNotes[appealId] || '').trim();
    if (!note) {
      toast.error('Please enter a resolution note explaining your decision.');
      return;
    }
    setResolvingAppealId(appealId);
    try {
      await api.post(`/company/skill-claims/appeals/${appealId}/resolve`, {
        decision,
        resolutionNote: note,
        verificationMethod: decision === 'REVERSED'
          ? (resolutionMethods[appealId] || 'MANUAL_REVIEWER')
          : undefined,
      });
      toast.success(
        decision === 'REVERSED'
          ? 'Appeal reversed — evidence accepted and verified'
          : 'Appeal upheld — previous decision stands'
      );
      setResolutionNotes((prev) => ({ ...prev, [appealId]: '' }));
      await loadAppeals();
      if (selectedCandidateId) await loadProfile(selectedCandidateId);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to resolve appeal');
    } finally {
      setResolvingAppealId(null);
    }
  };

  const openAppealsCount = appeals.filter((a) => String(a.status).toUpperCase() === 'OPEN').length;
  const currentCandidate = candidates.find((c) => c.id === selectedCandidateId) || null;

  return (
    <div>
      {/* Header */}
      <div className="page-header">
        <div className="breadcrumbs">
          <span>Evidence</span>
          <span className="breadcrumb-sep">/</span>
          <span className="breadcrumb-current">Skill Verification &amp; Appeals</span>
        </div>
        <div className="page-header-row">
          <div>
            <h1 className="page-title">Evidence &amp; Verification Center</h1>
            <p className="page-subtitle">
              Inspect authorized candidate skill evidence separately from assessment performance, and review open verification appeals.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => {
                loadCandidates();
                loadAppeals();
                if (selectedCandidateId) loadProfile(selectedCandidateId);
              }}
            >
              <RefreshCw size={14} /> Refresh
            </button>
            <Link href="/company/candidates" className="btn btn-gold btn-sm">
              <UserCheck size={14} /> Candidates Pipeline
            </Link>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-5">
        <button
          onClick={() => setActiveTab('profiles')}
          className={`btn btn-sm ${activeTab === 'profiles' ? 'btn-gold' : 'btn-secondary'}`}
        >
          <ShieldCheck size={14} /> Candidate Evidence
        </button>
        <button
          onClick={() => setActiveTab('appeals')}
          className={`btn btn-sm ${activeTab === 'appeals' ? 'btn-gold' : 'btn-secondary'}`}
        >
          <Scale size={14} /> Verification Appeals ({openAppealsCount} open)
        </button>
      </div>

      {/* Privacy Notice */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px',
        borderRadius: 8, background: '#f8fafc', border: '1px solid var(--border)',
        fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 20,
      }}>
        <Lock size={14} style={{ color: '#475569', flexShrink: 0 }} />
        <span>
          Only evidence explicitly shared with your company is shown here. Private candidate evidence remains hidden. Assessment performance and project ownership are kept strictly separate.
        </span>
      </div>

      {activeTab === 'profiles' && (
        <>
          {!isLoading && candidates.length === 0 && (
            <div className="card" style={{ padding: '48px 32px', textAlign: 'center' }}>
              <ShieldCheck size={32} style={{ color: '#b8860b', margin: '0 auto 12px' }} />
              <h2 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8 }}>
                No Candidate Evidence Yet
              </h2>
              <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', maxWidth: 500, margin: '0 auto 20px' }}>
                Verified skill profiles appear here once candidates target your vacancies and share supporting evidence or complete practical assessments.
              </p>
              <Link href="/company/vacancies" className="btn btn-gold">
                View Company Vacancies
              </Link>
            </div>
          )}

          {candidates.length > 0 && (
            <div className="card" style={{ marginBottom: 20, padding: '14px 18px' }}>
              <div className="flex items-center gap-3" style={{ flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-primary)' }}>
                  Select Candidate:
                </span>
                <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                  {candidates.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => setSelectedCandidateId(c.id)}
                      className={`btn btn-sm ${selectedCandidateId === c.id ? 'btn-gold' : 'btn-secondary'}`}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {currentCandidate && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="card" style={{ padding: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text-primary)' }}>{currentCandidate.name}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    {currentCandidate.vacancy} · Stage: {currentCandidate.stage}
                  </div>
                </div>
                <Link href={`/company/candidates/${currentCandidate.id}`} className="btn btn-secondary btn-sm">
                  Open Full Review <ArrowRight size={13} />
                </Link>
              </div>

              {summary && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
                  {[
                    { label: 'Verified', value: summary.verified, color: '#a16207' },
                    { label: 'Assessed', value: summary.assessed, color: '#2563eb' },
                    { label: 'Claimed', value: summary.claimed, color: '#b45309' },
                    { label: 'Rejected', value: summary.rejected, color: '#dc2626' },
                    { label: 'Not Assessed', value: summary.notAssessed, color: '#64748b' },
                  ].map((item) => (
                    <div key={item.label} className="card" style={{ padding: '12px 14px' }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                        {item.label}
                      </div>
                      <div style={{ fontSize: 22, fontWeight: 800, color: item.color }}>{item.value}</div>
                    </div>
                  ))}
                </div>
              )}

              {profileLoading && (
                <div className="card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)' }}>
                  <div className="spinner" style={{ margin: '0 auto 10px' }} />
                  Loading authorized evidence…
                </div>
              )}

              {!profileLoading && profileError && (
                <div className="card" style={{ padding: 20, color: '#b91c1c', background: '#fef2f2', borderColor: '#fecaca' }}>
                  {profileError}
                </div>
              )}

              {!profileLoading && !profileError && skills.length === 0 && (
                <div className="card" style={{ padding: 28, textAlign: 'center', color: 'var(--text-secondary)' }}>
                  No skill claims or shared evidence recorded for this candidate yet.
                </div>
              )}

              {!profileLoading && skills.map((skill) => {
                const status = skill.verificationStatus;
                const badgeClass =
                  status === 'VERIFIED' ? 'badge-green'
                  : status === 'ASSESSED' ? 'badge-blue'
                  : status === 'REJECTED' ? 'badge-red'
                  : status === 'CLAIMED' ? 'badge-yellow'
                  : 'badge-gray';
                return (
                  <div key={skill.skillKey} className="card" style={{ padding: 18 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 800, fontSize: 15, color: 'var(--text-primary)' }}>{skill.skillName}</span>
                        <span className="badge badge-gray" style={{ fontSize: 10.5 }}>{skill.category}</span>
                      </div>
                      <span className={`badge ${badgeClass}`}>{formatLabel(status)}</span>
                    </div>

                    <div className="grid-2" style={{ gap: 12, marginBottom: 12 }}>
                      <div style={{ padding: '10px 12px', borderRadius: 8, background: '#f8fafc', border: '1px solid var(--border)', fontSize: 12.5 }}>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>Assessment Performance</div>
                        <div>Status: <strong>{formatLabel(skill.assessmentPerformance?.status || 'NOT_ASSESSED')}</strong></div>
                        {skill.assessmentPerformance?.score !== null && skill.assessmentPerformance?.score !== undefined && (
                          <div>Attempt Score: <strong>{skill.assessmentPerformance.score}</strong></div>
                        )}
                      </div>
                      <div style={{ padding: '10px 12px', borderRadius: 8, background: '#f8fafc', border: '1px solid var(--border)', fontSize: 12.5 }}>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>Project Ownership</div>
                        <div>Status: <strong>{formatLabel(skill.projectOwnership?.status || 'UNVERIFIED')}</strong></div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Evaluated separately from assessment results.</div>
                      </div>
                    </div>

                    {(skill.supportingEvidence || []).length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {skill.supportingEvidence.map((ev) => (
                          <div key={ev.id} style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 12.5 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <div>
                                <strong>{ev.title}</strong>{' '}
                                <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>({formatLabel(ev.evidenceType)})</span>
                              </div>
                              <span className="badge badge-gray" style={{ fontSize: 10.5 }}>{formatLabel(ev.reviewStatus)}</span>
                            </div>
                            {ev.externalUrl && isSafeDisplayUrl(ev.externalUrl) && (
                              <a
                                href={ev.externalUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: '#2563eb', marginTop: 6 }}
                              >
                                Open shared artifact <ExternalLink size={11} />
                              </a>
                            )}
                            <EvidenceSignalBadge evidenceId={ev.id} />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>No shared supporting evidence submitted yet.</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {activeTab === 'appeals' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {appealsLoading && (
            <div className="card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)' }}>
              <div className="spinner" style={{ margin: '0 auto 10px' }} />
              Loading verification appeals…
            </div>
          )}
          {!appealsLoading && appeals.length === 0 && (
            <div className="card" style={{ padding: 36, textAlign: 'center' }}>
              <Scale size={28} style={{ color: '#94a3b8', margin: '0 auto 10px' }} />
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>No verification appeals</div>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
                When a candidate contests a rejected or limited evidence decision, it appears here for human review.
              </p>
            </div>
          )}
          {!appealsLoading && appeals.map((ap) => {
            const isOpen = String(ap.status).toUpperCase() === 'OPEN';
            return (
              <div key={ap.id} className="card" style={{ padding: 18 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 14.5, color: 'var(--text-primary)' }}>
                      {ap.evidence_title || 'Evidence Appeal'}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Candidate: {ap.candidate_name || ap.candidate_email || ap.candidate_id} · Submitted {new Date(ap.created_at).toLocaleString()}
                    </div>
                  </div>
                  <span className={`badge ${isOpen ? 'badge-yellow' : ap.status === 'REVERSED' ? 'badge-green' : 'badge-gray'}`}>
                    {formatLabel(ap.status)}
                  </span>
                </div>

                <div style={{ padding: '10px 12px', borderRadius: 8, background: '#f8fafc', border: '1px solid var(--border)', fontSize: 13, color: 'var(--text-primary)', marginBottom: 10 }}>
                  <strong>Candidate Reason:</strong> {ap.reason}
                  {ap.supporting_url && isSafeDisplayUrl(ap.supporting_url) && (
                    <div style={{ marginTop: 6 }}>
                      <a href={ap.supporting_url} target="_blank" rel="noopener noreferrer" style={{ color: '#2563eb', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        View supporting link <ExternalLink size={11} />
                      </a>
                    </div>
                  )}
                </div>

                {ap.resolution_note && !isOpen && (
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', padding: '8px 12px', borderRadius: 6, background: '#fffdf5', border: '1px solid #fde68a' }}>
                    <strong>Resolution:</strong> {ap.resolution_note}
                  </div>
                )}

                {isOpen && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                    <textarea
                      rows={2}
                      placeholder="Explain your review decision (required for both Uphold and Reverse)..."
                      value={resolutionNotes[ap.id] || ''}
                      onChange={(e) => setResolutionNotes((prev) => ({ ...prev, [ap.id]: e.target.value }))}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 13 }}
                    />
                    <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <select
                        value={resolutionMethods[ap.id] || 'MANUAL_REVIEWER'}
                        onChange={(e) => setResolutionMethods((prev) => ({ ...prev, [ap.id]: e.target.value }))}
                        style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 12.5 }}
                        aria-label="Verification method if reversed"
                      >
                        {VERIFICATION_METHOD_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                      <div className="flex gap-2">
                        <button
                          className="btn btn-secondary btn-sm"
                          disabled={resolvingAppealId === ap.id}
                          onClick={() => handleResolveAppeal(ap.id, 'UPHELD')}
                        >
                          <XCircle size={13} /> Uphold Decision
                        </button>
                        <button
                          className="btn btn-gold btn-sm"
                          disabled={resolvingAppealId === ap.id}
                          onClick={() => handleResolveAppeal(ap.id, 'REVERSED')}
                        >
                          <CheckCircle2 size={13} /> Reverse &amp; Verify
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
