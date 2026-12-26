'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  Plus,
  ExternalLink,
  Lock,
  Globe,
  Scale,
  X,
} from 'lucide-react';
import api from '@/lib/api';
import toast from 'react-hot-toast';
import { useRealtimeEvent } from '@/contexts/RealtimeContext';
import { SkillProofBadge } from './SkillProofBadge';
import {
  CandidateSkillProfileItem,
  CandidateSkillProfileSummary,
  formatLabel,
  isSafeDisplayUrl,
} from '@/lib/skillProof';

const EVIDENCE_TYPE_OPTIONS = [
  { value: 'PROJECT_SUBMISSION', label: 'Project Submission' },
  { value: 'GITHUB_REPO', label: 'GitHub Repository & Contributions' },
  { value: 'LIVE_DEMO', label: 'Live Project Demo' },
  { value: 'TECHNICAL_TASK', label: 'Technical Task' },
  { value: 'CODING_CHALLENGE', label: 'Coding Challenge' },
  { value: 'PRACTICAL_ASSESSMENT', label: 'Practical Assessment Result' },
  { value: 'CERTIFICATE', label: 'Certificate / Credential' },
  { value: 'WORK_SAMPLE', label: 'Work Sample' },
  { value: 'PORTFOLIO', label: 'Portfolio Item' },
  { value: 'REFERENCE', label: 'Employer / Mentor Reference' },
];

const STATUS_FILTERS = [
  { key: 'ALL', label: 'All Skills' },
  { key: 'VERIFIED', label: 'Verified' },
  { key: 'ASSESSED', label: 'Assessed' },
  { key: 'CLAIMED', label: 'Claimed' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'NOT_ASSESSED', label: 'Not Assessed' },
] as const;

export function CandidateSkillProfilePanel() {
  const [skills, setSkills] = useState<CandidateSkillProfileItem[]>([]);
  const [summary, setSummary] = useState<CandidateSkillProfileSummary>({
    total: 0,
    claimed: 0,
    assessed: 0,
    verified: 0,
    rejected: 0,
    notAssessed: 0,
  });
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('ALL');

  // Evidence submission form state
  const [showSubmit, setShowSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [evSkillName, setEvSkillName] = useState('');
  const [evType, setEvType] = useState('PROJECT_SUBMISSION');
  const [evTitle, setEvTitle] = useState('');
  const [evDescription, setEvDescription] = useState('');
  const [evUrl, setEvUrl] = useState('');
  const [evVisibility, setEvVisibility] = useState<'SHARED' | 'PRIVATE'>('SHARED');

  // Appeal modal state
  const [appealEvidenceId, setAppealEvidenceId] = useState<string | null>(null);
  const [appealSkillName, setAppealSkillName] = useState('');
  const [appealReason, setAppealReason] = useState('');
  const [appealUrl, setAppealUrl] = useState('');
  const [appealing, setAppealing] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/candidate/skill-claims/profile');
      setSkills(Array.isArray(res.data?.skills) ? res.data.skills : []);
      if (res.data?.summary) setSummary(res.data.summary);
    } catch {
      setSkills([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useRealtimeEvent('evidence:updated', () => {
    loadProfile();
  });
  useRealtimeEvent('appeal:updated', () => {
    loadProfile();
  });

  const filteredSkills = useMemo(() => {
    if (filter === 'ALL') return skills;
    return skills.filter((s) => s.verificationStatus === filter);
  }, [skills, filter]);

  const openEvidenceModal = (skillName = '') => {
    setEvSkillName(skillName);
    setEvTitle('');
    setEvDescription('');
    setEvUrl('');
    setEvType('PROJECT_SUBMISSION');
    setEvVisibility('SHARED');
    setShowSubmit(true);
  };

  const handleSubmitEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evSkillName.trim() || !evTitle.trim()) {
      toast.error('Please enter both a skill name and an evidence title.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/candidate/skill-claims/evidence', {
        skillName: evSkillName.trim(),
        evidenceType: evType,
        title: evTitle.trim(),
        description: evDescription.trim() || null,
        externalUrl: evUrl.trim() || null,
        visibility: evVisibility,
      });
      toast.success('Evidence submitted for verification review.');
      setShowSubmit(false);
      await loadProfile();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not submit evidence.');
    } finally {
      setSubmitting(false);
    }
  };

  const openAppealModal = (evidenceId: string, skillName: string) => {
    setAppealEvidenceId(evidenceId);
    setAppealSkillName(skillName);
    setAppealReason('');
    setAppealUrl('');
  };

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appealEvidenceId) return;
    if (appealReason.trim().length < 10) {
      toast.error('Please provide at least 10 characters explaining your appeal.');
      return;
    }
    setAppealing(true);
    try {
      await api.post(`/candidate/skill-claims/evidence/${appealEvidenceId}/appeal`, {
        reason: appealReason.trim(),
        supportingUrl: appealUrl.trim() || null,
      });
      toast.success('Appeal submitted for reviewer reconsideration.');
      setAppealEvidenceId(null);
      await loadProfile();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not submit appeal.');
    } finally {
      setAppealing(false);
    }
  };

  return (
    <div className="card" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ fontSize: 16, fontWeight: 800, margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={18} style={{ color: '#047857' }} />
            <span>Candidate Skill Verification Profile</span>
          </h2>
          <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', margin: '4px 0 0', maxWidth: 640 }}>
            Track the difference between skills you claim and skills supported by assessments or reviewer-accepted evidence.
            Assessment performance and project ownership are verified separately.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-gold btn-sm"
          onClick={() => openEvidenceModal('')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <Plus size={14} /> Submit Evidence
        </button>
      </div>

      {/* Summary Counts (no match score or percentage) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
        {[
          { label: 'Verified', value: summary.verified, color: '#047857', bg: '#ecfdf5', border: '#a7f3d0', icon: ShieldCheck },
          { label: 'Assessed', value: summary.assessed, color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe', icon: CheckCircle2 },
          { label: 'Claimed', value: summary.claimed, color: '#b45309', bg: '#fffbeb', border: '#fde68a', icon: Clock },
          { label: 'Rejected', value: summary.rejected, color: '#be123c', bg: '#fff1f2', border: '#fecdd3', icon: XCircle },
          { label: 'Not Assessed', value: summary.notAssessed, color: '#475569', bg: '#f8fafc', border: '#cbd5e1', icon: AlertCircle },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              style={{
                padding: '12px 14px',
                borderRadius: 10,
                background: stat.bg,
                border: `1px solid ${stat.border}`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 700, color: stat.color }}>
                <Icon size={13} /> {stat.label}
              </div>
              <div style={{ fontSize: 22, fontWeight: 800, color: stat.color, marginTop: 4 }}>{stat.value}</div>
            </div>
          );
        })}
      </div>

      {/* Filter Bar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {STATUS_FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className="btn btn-xs"
              style={{
                borderRadius: 8,
                padding: '5px 11px',
                fontSize: 12,
                fontWeight: 700,
                background: active ? '#0f172a' : '#f1f5f9',
                color: active ? '#ffffff' : '#334155',
                border: `1px solid ${active ? '#0f172a' : '#cbd5e1'}`,
              }}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {/* Inline Evidence Submission Panel */}
      {showSubmit && (
        <form
          onSubmit={handleSubmitEvidence}
          style={{
            padding: 18,
            borderRadius: 12,
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>Submit Supporting Skill Evidence</strong>
            <button type="button" onClick={() => setShowSubmit(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}>
              <X size={16} />
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div>
              <label className="form-label" style={{ fontSize: 11.5, fontWeight: 700 }}>Skill Name *</label>
              <input
                type="text"
                className="input-field"
                value={evSkillName}
                onChange={(e) => setEvSkillName(e.target.value)}
                placeholder="e.g. Node.js, PostgreSQL, React"
                required
              />
            </div>
            <div>
              <label className="form-label" style={{ fontSize: 11.5, fontWeight: 700 }}>Evidence Type *</label>
              <select className="input-field" value={evType} onChange={(e) => setEvType(e.target.value)}>
                {EVIDENCE_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="form-label" style={{ fontSize: 11.5, fontWeight: 700 }}>Visibility</label>
              <select
                className="input-field"
                value={evVisibility}
                onChange={(e) => setEvVisibility(e.target.value === 'PRIVATE' ? 'PRIVATE' : 'SHARED')}
              >
                <option value="SHARED">Shared with authorized companies</option>
                <option value="PRIVATE">Private (only visible to you)</option>
              </select>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
            <div>
              <label className="form-label" style={{ fontSize: 11.5, fontWeight: 700 }}>Evidence Title *</label>
              <input
                type="text"
                className="input-field"
                value={evTitle}
                onChange={(e) => setEvTitle(e.target.value)}
                placeholder="e.g. REST API Service with JWT Auth"
                required
              />
            </div>
            <div>
              <label className="form-label" style={{ fontSize: 11.5, fontWeight: 700 }}>Artifact URL (http/https)</label>
              <input
                type="url"
                className="input-field"
                value={evUrl}
                onChange={(e) => setEvUrl(e.target.value)}
                placeholder="https://github.com/username/project"
              />
            </div>
          </div>
          <div>
            <label className="form-label" style={{ fontSize: 11.5, fontWeight: 700 }}>Context &amp; Your Contribution</label>
            <textarea
              className="input-field"
              rows={2}
              value={evDescription}
              onChange={(e) => setEvDescription(e.target.value)}
              placeholder="Explain what you built, which part you owned, and how it demonstrates this skill."
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowSubmit(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
              {submitting ? 'Submitting…' : 'Submit for Verification'}
            </button>
          </div>
        </form>
      )}

      {/* Inline Appeal Form */}
      {appealEvidenceId && (
        <form
          onSubmit={handleSubmitAppeal}
          style={{
            padding: 18,
            borderRadius: 12,
            background: '#fff1f2',
            border: '1px solid #fecdd3',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 14, color: '#9f1239', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Scale size={15} /> Appeal Verification Decision — {appealSkillName}
            </strong>
            <button type="button" onClick={() => setAppealEvidenceId(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9f1239' }}>
              <X size={16} />
            </button>
          </div>
          <textarea
            className="input-field"
            rows={2}
            value={appealReason}
            onChange={(e) => setAppealReason(e.target.value)}
            placeholder="Explain why this decision should be reconsidered or what additional context clarifies your work (min 10 chars)."
            required
          />
          <input
            type="url"
            className="input-field"
            value={appealUrl}
            onChange={(e) => setAppealUrl(e.target.value)}
            placeholder="Optional supporting link (https://...)"
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAppealEvidenceId(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={appealing}>
              {appealing ? 'Submitting Appeal…' : 'Submit Appeal'}
            </button>
          </div>
        </form>
      )}

      {/* Skill List */}
      {loading ? (
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Loading skill verification profile…</div>
      ) : filteredSkills.length === 0 ? (
        <div style={{ padding: 20, borderRadius: 10, background: '#f8fafc', border: '1px dashed #cbd5e1', fontSize: 13, color: 'var(--text-secondary)' }}>
          {skills.length === 0
            ? 'No verified or claimed skills recorded yet. Upload a resume above, confirm your skills in a target workspace, or click "Submit Evidence".'
            : 'No skills match the selected status filter.'}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {filteredSkills.map((skill) => {
            const levelKey = skill.verificationStatus.toLowerCase();
            return (
              <div
                key={skill.skillKey}
                style={{
                  padding: '16px 18px',
                  borderRadius: 12,
                  border: '1px solid var(--border)',
                  background: '#ffffff',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                {/* Row Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-primary)' }}>{skill.skillName}</span>
                      <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 7px', borderRadius: 4, background: '#f1f5f9', color: '#475569' }}>
                        {skill.category}
                      </span>
                      <span style={{ fontSize: 11, color: '#64748b' }}>
                        Source: <strong>{formatLabel(skill.source)}</strong>
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                      Next action: {skill.nextAction}
                    </div>
                  </div>
                  <SkillProofBadge
                    item={{
                      skillName: skill.skillName,
                      proofLevel: levelKey,
                      status:
                        skill.verificationStatus === 'VERIFIED'
                          ? 'meets'
                          : skill.verificationStatus === 'ASSESSED'
                            ? (skill.assessmentPerformance?.passed ? 'meets' : 'partial')
                            : skill.verificationStatus === 'REJECTED'
                              ? 'rejected'
                              : skill.verificationStatus === 'CLAIMED'
                                ? 'partial'
                                : 'missing',
                    }}
                  />
                </div>

                {/* Separated Proof Dimensions */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 10 }}>
                  {/* Dimension 1: Assessment Performance */}
                  <div style={{ padding: '10px 12px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: 11, fontWeight: 800, color: '#334155', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                      Assessment Performance
                    </div>
                    {skill.assessmentPerformance?.score !== null ? (
                      <div style={{ fontSize: 12.5, color: '#0f172a', marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span>
                          Score: <strong>{skill.assessmentPerformance.score}%</strong> ({skill.assessmentPerformance.passed ? 'Passed' : 'Partial'})
                        </span>
                        {skill.assessmentPerformance.attemptId && (
                          <span style={{ fontSize: 11, color: '#64748b' }}>Attempt: {skill.assessmentPerformance.attemptId}</span>
                        )}
                        {skill.assessmentPerformance.date && (
                          <span style={{ fontSize: 11, color: '#64748b' }}>
                            Date: {new Date(skill.assessmentPerformance.date).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>Not assessed yet</div>
                    )}
                  </div>

                  {/* Dimension 2: Project Ownership */}
                  <div style={{ padding: '10px 12px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: 11, fontWeight: 800, color: '#334155', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                      Project Ownership
                    </div>
                    <div style={{ fontSize: 12.5, color: '#0f172a', marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span>Status: <strong>{formatLabel(skill.projectOwnership?.status || 'NOT_VERIFIED')}</strong></span>
                      {skill.projectOwnership?.verificationMethod && (
                        <span style={{ fontSize: 11, color: '#64748b' }}>Method: {formatLabel(skill.projectOwnership.verificationMethod)}</span>
                      )}
                      {skill.projectOwnership?.verifiedAt && (
                        <span style={{ fontSize: 11, color: '#64748b' }}>
                          Verified: {new Date(skill.projectOwnership.verifiedAt).toLocaleDateString()}
                        </span>
                      )}
                      {skill.projectOwnership?.reviewer && (
                        <span style={{ fontSize: 11, color: '#64748b' }}>Reviewer: {skill.projectOwnership.reviewer}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Rejection Banner */}
                {skill.rejectionReason && (
                  <div style={{ padding: '10px 12px', borderRadius: 8, background: '#fff1f2', border: '1px solid #fecdd3', fontSize: 12.5, color: '#9f1239' }}>
                    <strong>Rejection reason:</strong> {skill.rejectionReason}
                  </div>
                )}

                {/* Supporting Evidence Items */}
                {skill.supportingEvidence.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: '#475569' }}>
                      Supporting Evidence ({skill.supportingEvidence.length})
                    </div>
                    {skill.supportingEvidence.map((ev) => (
                      <div
                        key={ev.id}
                        style={{
                          padding: '8px 12px',
                          borderRadius: 8,
                          background: '#fafaf9',
                          border: '1px solid var(--border)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 8,
                          fontSize: 12,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong>{ev.title}</strong>
                          <span style={{ color: '#64748b' }}>{formatLabel(ev.evidenceType)}</span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: ev.visibility === 'PRIVATE' ? '#475569' : '#0f766e', fontWeight: 600 }}>
                            {ev.visibility === 'PRIVATE' ? <Lock size={11} /> : <Globe size={11} />}
                            {ev.visibility === 'PRIVATE' ? 'Private' : 'Shared'}
                          </span>
                          <span style={{ fontWeight: 700, color: ev.reviewStatus === 'ACCEPTED' ? '#047857' : ev.reviewStatus === 'REJECTED' ? '#be123c' : '#b45309' }}>
                            {formatLabel(ev.reviewStatus)}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          {isSafeDisplayUrl(ev.externalUrl) && (
                            <a
                              href={ev.externalUrl!}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#1d4ed8', fontWeight: 600, textDecoration: 'none' }}
                            >
                              View <ExternalLink size={11} />
                            </a>
                          )}
                          {ev.reviewStatus === 'REJECTED' && (ev.appeals || []).every((a) => !['OPEN', 'UNDER_REVIEW'].includes(a.status)) && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-xs"
                              onClick={() => openAppealModal(ev.id, skill.skillName)}
                              style={{ fontSize: 11, padding: '3px 8px' }}
                            >
                              Appeal
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Open Appeals Notice */}
                {skill.openAppeals.length > 0 && (
                  <div style={{ fontSize: 12, color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', padding: '8px 12px', borderRadius: 8 }}>
                    <strong>Appeal submitted:</strong> Status is {formatLabel(skill.openAppeals[0].status)}. A reviewer will reconsider your explanation.
                  </div>
                )}

                {/* Card Actions */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                  {skill.verificationStatus !== 'VERIFIED' && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      onClick={() => openEvidenceModal(skill.skillName)}
                      style={{ fontSize: 11.5, padding: '5px 10px' }}
                    >
                      {skill.verificationStatus === 'REJECTED' ? 'Resubmit Evidence' : 'Add Evidence'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
