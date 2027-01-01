'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import {
  Target,
  BookOpen,
  Cpu,
  FileCheck,
  Shield,
  Users,
  Mic,
  UserCheck,
  TrendingDown,
  AlertCircle,
  ChevronRight,
  ExternalLink,
  BarChart3,
  Zap,
  Sparkles,
  EyeOff,
} from 'lucide-react';
import api from '@/lib/api';
import { allowedNext } from '@/lib/decisionFlow';
import { ExplainableShortlistPanel } from '@/components/features/ExplainableShortlistPanel';
import { InterestedCandidatesPanel } from '@/components/features/InterestedCandidatesPanel';
import { PilotFeedbackCard } from '@/components/features/PilotFeedbackCard';
import RequirementCalibrator from '@/components/features/RequirementCalibrator';
import RejectReasonDialog from '@/components/features/RejectReasonDialog';

export interface FunnelData {
  interestedCandidates?: number;
  targetsCreated: number;
  preparationStarted: number;
  practiceCompleted: number;
  assessmentSubmitted: number;
  evidenceSubmitted: number;
  coverageQualified: number;
  shortlisted: number;
  interviewed: number;
  hired: number;
}

export interface ReadinessFunnelResponse {
  vacancyId: string;
  roleTitle: string;
  roleStatus: string;
  companyId: string;
  funnel: FunnelData;
}

export interface ReadyCandidate {
  candidate_id: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  candidate_label?: string;
  identity_revealed?: boolean;
  target_id: string;
  target_status: string;
  coverage_pct: number;
  assessment_status: string | null;
  grading_status: string | null;
  assessment_score: number | null;
  assessment_submitted_at: string | null;
  evidence_count: number;
  evidence_approved_count: number;
  targeted_at: string;
  last_activity_at: string;
  recruiter_decision: string;
  recruiter_decided_at: string | null;
}

interface CandidateSummary {
  totalTargets: number;
  coverageQualified: number;
  shortlisted: number;
  pendingReview: number;
}

const EMPTY_FUNNEL: FunnelData = {
  interestedCandidates: 0,
  targetsCreated: 0,
  preparationStarted: 0,
  practiceCompleted: 0,
  assessmentSubmitted: 0,
  evidenceSubmitted: 0,
  coverageQualified: 0,
  shortlisted: 0,
  interviewed: 0,
  hired: 0,
};

const GOLD_STAGE_STYLE = {
  color: '#92400e',
  barColor: '#b8860b',
  bg: '#fffbeb',
  border: '#e9e0c9',
};

const FUNNEL_STAGES = [
  { key: 'interestedCandidates' as keyof FunnelData, label: 'Interested Candidates', sublabel: 'Candidates who expressed interest in this role', icon: Sparkles },
  { key: 'targetsCreated' as keyof FunnelData, label: 'Target Created', sublabel: 'Candidates who committed to this role', icon: Target },
  { key: 'preparationStarted' as keyof FunnelData, label: 'Preparation Started', sublabel: 'Candidates who began learning resources', icon: BookOpen },
  { key: 'practiceCompleted' as keyof FunnelData, label: 'Practice Completed', sublabel: 'Candidates who submitted practice assessments', icon: Cpu },
  { key: 'assessmentSubmitted' as keyof FunnelData, label: 'Assessment Submitted', sublabel: 'Candidates who completed official assessments', icon: FileCheck },
  { key: 'evidenceSubmitted' as keyof FunnelData, label: 'Evidence Submitted', sublabel: 'Candidates who submitted verifiable artifacts', icon: Shield },
  { key: 'coverageQualified' as keyof FunnelData, label: 'Coverage Qualified', sublabel: 'Candidates meeting ≥60% requirement coverage', icon: BarChart3 },
  { key: 'shortlisted' as keyof FunnelData, label: 'Shortlisted by Recruiter', sublabel: 'Candidates advanced by recruiter decision', icon: UserCheck },
  { key: 'interviewed' as keyof FunnelData, label: 'Interviewed', sublabel: 'Candidates who attended an interview', icon: Mic },
  { key: 'hired' as keyof FunnelData, label: 'Hired', sublabel: 'Candidates selected for the role', icon: Zap },
];

const DECISION_LABELS: Record<string, string> = {
  SHORTLISTED: 'Shortlist',
  REQUEST_MORE_EVIDENCE: 'Request Evidence',
  ON_HOLD: 'Put On Hold',
  INTERVIEW_SCHEDULED: 'Schedule Interview',
  INTERVIEWED: 'Mark Interviewed',
  OFFERED: 'Extend Offer',
  HIRED: 'Mark Hired',
  REJECTED: 'Reject',
};

function getDecisionBadgeStyle(decision: string): { bg: string; color: string; border: string } {
  const key = (decision || 'PENDING_REVIEW').toUpperCase();
  if (key === 'REJECTED') {
    return { bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' };
  }
  if (key === 'HIRED' || key === 'OFFERED') {
    return { bg: '#fef3c7', color: '#854d0e', border: '#d4af37' };
  }
  if (key === 'SHORTLISTED' || key === 'INTERVIEW_SCHEDULED' || key === 'INTERVIEWED') {
    return { bg: '#fffbeb', color: '#92400e', border: '#fde68a' };
  }
  if (key === 'REQUEST_MORE_EVIDENCE' || key === 'ON_HOLD') {
    return { bg: '#fffdf7', color: '#92400e', border: '#e9e0c9' };
  }
  return { bg: '#f8fafc', color: '#475569', border: '#e2e8f0' };
}

function dropPct(current: number, next: number): string {
  if (current === 0) return '—';
  const dropped = ((current - next) / current) * 100;
  return `${Math.max(0, dropped).toFixed(0)}% drop`;
}

function barWidth(value: number, max: number): number {
  if (value <= 0 || max <= 0) return 0;
  return Math.max(4, Math.round((value / max) * 100));
}

function displayCandidateName(c: ReadyCandidate): { primary: string; secondary: string; isHidden: boolean } {
  const revealed = c.identity_revealed === true;
  const fullName = `${c.first_name || ''} ${c.last_name || ''}`.trim();
  if (revealed && fullName) {
    return { primary: fullName, secondary: c.email || '', isHidden: false };
  }
  return {
    primary: c.candidate_label || 'Candidate',
    secondary: revealed ? (c.email || '') : 'Identity hidden until shortlisted',
    isHidden: !revealed,
  };
}

interface RoleReadinessConsoleProps {
  vacancyId: string;
  refreshKey?: number;
  onMetaLoaded?: (meta: { roleTitle: string; roleStatus: string }) => void;
  showValueExplainer?: boolean;
  defaultShowCandidates?: boolean;
}

export function RoleReadinessConsole({
  vacancyId,
  refreshKey = 0,
  onMetaLoaded,
  showValueExplainer = false,
  defaultShowCandidates = true,
}: RoleReadinessConsoleProps) {
  const [funnel, setFunnel] = useState<ReadinessFunnelResponse | null>(null);
  const [readyCandidates, setReadyCandidates] = useState<ReadyCandidate[]>([]);
  const [summary, setSummary] = useState<CandidateSummary>({
    totalTargets: 0,
    coverageQualified: 0,
    shortlisted: 0,
    pendingReview: 0,
  });
  const [showCandidates, setShowCandidates] = useState(defaultShowCandidates);
  const [loading, setLoading] = useState(true);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [decidingTargetId, setDecidingTargetId] = useState<string | null>(null);

  const loadCandidates = useCallback(async (filter: string = '') => {
    if (!vacancyId) return;
    setCandidatesLoading(true);
    try {
      const url = `/company/vacancies/${vacancyId}/ready-candidates${filter ? `?filter=${encodeURIComponent(filter)}` : ''}`;
      const res = await api.get(url);
      setReadyCandidates(res.data?.candidates || []);
      if (res.data?.summary) {
        setSummary(res.data.summary);
      }
      setActiveFilter(filter);
    } catch (err: any) {
      setReadyCandidates([]);
      toast.error(err.response?.data?.error || 'Failed to load candidates.');
    } finally {
      setCandidatesLoading(false);
    }
  }, [vacancyId]);

  const loadAll = useCallback(async () => {
    if (!vacancyId) return;
    setLoading(true);
    setError('');
    try {
      const [funnelRes, candRes] = await Promise.all([
        api.get(`/company/vacancies/${vacancyId}/readiness-funnel`),
        api.get(`/company/vacancies/${vacancyId}/ready-candidates${activeFilter ? `?filter=${encodeURIComponent(activeFilter)}` : ''}`),
      ]);
      setFunnel(funnelRes.data);
      setReadyCandidates(candRes.data?.candidates || []);
      if (candRes.data?.summary) {
        setSummary(candRes.data.summary);
      }
      if (onMetaLoaded && funnelRes.data?.roleTitle) {
        onMetaLoaded({ roleTitle: funnelRes.data.roleTitle, roleStatus: funnelRes.data.roleStatus || '' });
      }
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to load readiness funnel.');
      setFunnel(null);
      setReadyCandidates([]);
    } finally {
      setLoading(false);
    }
  }, [vacancyId, activeFilter, onMetaLoaded]);

  useEffect(() => {
    if (vacancyId) {
      loadAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vacancyId, refreshKey]);

  const submitDecision = async (targetId: string, decision: string, rejectionReasons?: string[]) => {
    setDecidingTargetId(targetId);
    try {
      await api.post(`/company/vacancies/${vacancyId}/candidates/${targetId}/decision`, {
        decision,
        rejectionReasons,
      });
      toast.success(`Decision updated to ${decision.replace(/_/g, ' ')}`);
      await loadAll();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to save decision');
    } finally {
      setDecidingTargetId(null);
    }
  };

  const handleDecision = (targetId: string, decision: string) => {
    if (decision === 'REJECTED') {
      setRejectTargetId(targetId);
      return;
    }
    submitDecision(targetId, decision);
  };

  if (loading) {
    return (
      <div
        style={{
          background: '#ffffff',
          borderRadius: 14,
          border: '1px solid #e9e0c9',
          padding: '60px 24px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: 320,
        }}
      >
        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: '50%',
            border: '3px solid #e9e0c9',
            borderTopColor: '#b8860b',
            animation: 'spin 0.8s linear infinite',
            marginBottom: 14,
          }}
        />
        <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>
          Loading Readiness Pipeline
        </div>
        <div style={{ fontSize: 12.5, color: '#64748b' }}>
          Retrieving verified target metrics, coverage, and decisions…
        </div>
      </div>
    );
  }

  if (error || !funnel) {
    return (
      <div
        style={{
          background: '#ffffff',
          borderRadius: 14,
          padding: '36px 32px',
          border: '1px solid #e9e0c9',
          textAlign: 'center',
          maxWidth: 560,
          margin: '32px auto',
        }}
      >
        <AlertCircle size={38} style={{ color: '#b91c1c', margin: '0 auto 12px' }} />
        <h2 style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', marginBottom: 8 }}>Funnel Unavailable</h2>
        <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>
          {error || 'Vacancy not found or access denied.'}
        </p>
        <Link href="/company/vacancies" className="btn btn-secondary" style={{ textDecoration: 'none' }}>
          ← Back to Vacancies
        </Link>
      </div>
    );
  }

  const funnelData: FunnelData = { ...EMPTY_FUNNEL, ...(funnel.funnel || {}) };
  const maxValue = Math.max(funnelData.interestedCandidates || 0, funnelData.targetsCreated || 1);
  const filteredOutCount = Math.max(0, funnelData.targetsCreated - funnelData.coverageQualified);

  const tableHeading =
    activeFilter === 'coverage_qualified'
      ? `Coverage-Qualified Candidates (${readyCandidates.length})`
      : activeFilter === 'shortlisted'
      ? `Shortlisted & Later Stages (${readyCandidates.length})`
      : activeFilter === 'pending_review'
      ? `Pending Review (${readyCandidates.length})`
      : `Targeted Candidates (${readyCandidates.length})`;

  const tableSubtitle =
    activeFilter === 'coverage_qualified'
      ? 'Candidates meeting the ≥60% requirement coverage threshold'
      : activeFilter === 'shortlisted'
      ? 'Candidates whose recruiter decision has revealed their identity'
      : `${summary.coverageQualified} of ${summary.totalTargets} meet ≥60% coverage · Showing candidates with a Target for this role`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* ── Screening Efficiency Summary (Pure White & Gold) ──────── */}
      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e9e0c9',
          borderRadius: 14,
          padding: '20px 24px',
          boxShadow: '0 1px 3px rgba(184, 134, 11, 0.06)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 18,
        }}
      >
        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 11,
              fontWeight: 800,
              color: '#92400e',
              textTransform: 'uppercase',
              letterSpacing: '0.6px',
              marginBottom: 8,
            }}
          >
            <Zap size={13} style={{ color: '#b8860b' }} />
            Recruiter Screening Efficiency
          </div>
          <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', lineHeight: 1.4, letterSpacing: '-0.2px' }}>
            Recruiter reviews only the{' '}
            <span
              style={{
                color: '#854d0e',
                background: '#fffbeb',
                border: '1px solid #fde68a',
                padding: '1px 7px',
                borderRadius: 6,
                whiteSpace: 'nowrap',
              }}
            >
              {funnelData.coverageQualified} candidate{funnelData.coverageQualified === 1 ? '' : 's'} meeting coverage
            </span>
            , not all {funnelData.targetsCreated}.
          </div>
          <div style={{ fontSize: 12.5, color: '#475569', marginTop: 8, lineHeight: 1.55 }}>
            {filteredOutCount} candidate{filteredOutCount === 1 ? ' filters themselves' : 's filter themselves'} before human review through transparent competency thresholds — no arbitrary keyword rejection.
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(108px, 1fr))', gap: 10, flex: '0 1 auto', width: 'min(100%, 490px)' }}>
          {[
            { label: 'Targets Created', val: funnelData.targetsCreated, highlight: false },
            { label: 'Assessment Ready', val: funnelData.assessmentSubmitted, highlight: false },
            { label: 'Coverage Qualified', val: funnelData.coverageQualified, highlight: true },
            { label: 'Shortlisted', val: funnelData.shortlisted, highlight: true },
          ].map(({ label, val, highlight }) => (
            <div
              key={label}
              style={{
                background: highlight ? '#fffbeb' : '#ffffff',
                border: `1px solid ${highlight ? '#fde68a' : '#e9e0c9'}`,
                borderRadius: 10,
                padding: '12px 10px',
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  fontSize: 22,
                  fontWeight: 900,
                  color: highlight ? '#854d0e' : '#0f172a',
                  lineHeight: 1,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {val}
              </div>
              <div style={{ fontSize: 11, color: '#64748b', marginTop: 5, fontWeight: 600, lineHeight: 1.25 }}>
                {label}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Unified Funnel Bars (10 stages) ───────────────────────── */}
      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e9e0c9',
          borderRadius: 14,
          overflow: 'hidden',
          boxShadow: '0 1px 3px rgba(184, 134, 11, 0.06)',
        }}
      >
        <div
          style={{
            padding: '16px 24px',
            borderBottom: '1px solid #e9e0c9',
            background: '#fffdf7',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <TrendingDown size={18} style={{ color: '#b8860b' }} />
            <span style={{ fontWeight: 800, fontSize: 15, color: '#0f172a' }}>
              Candidate Readiness Pipeline
            </span>
            <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>
              ({FUNNEL_STAGES.length} measurable stages)
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowCandidates((prev) => !prev)}
            className="btn btn-gold btn-sm"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Users size={14} />
            <span>{showCandidates ? 'Hide Candidate Table' : `View Candidates (${funnelData.targetsCreated})`}</span>
          </button>
        </div>

        <div style={{ padding: '6px 0' }}>
          {FUNNEL_STAGES.map((stage, idx) => {
            const stageVal = funnelData[stage.key] ?? 0;
            const nextStage = FUNNEL_STAGES[idx + 1];
            const nextVal = nextStage ? (funnelData[nextStage.key] ?? null) : null;
            const width = barWidth(stageVal, maxValue);
            const Icon = stage.icon;

            return (
              <div
                key={stage.key}
                className="funnel-stage-row"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 16,
                  padding: '12px 24px',
                  borderBottom: idx < FUNNEL_STAGES.length - 1 ? '1px solid #f5f0e1' : 'none',
                }}
              >
                <div
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    background: GOLD_STAGE_STYLE.bg,
                    border: `1px solid ${GOLD_STAGE_STYLE.border}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Icon size={15} style={{ color: stageVal > 0 ? '#b8860b' : '#94a3b8' }} />
                </div>

                <div className="funnel-stage-label-wrap" style={{ minWidth: 0, flex: '0 0 220px' }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {stage.label}
                  </div>
                  <div className="funnel-stage-sublabel" style={{ fontSize: 11, color: '#64748b', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {stage.sublabel}
                  </div>
                </div>

                <div className="funnel-stage-bar-wrap" style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ height: 10, background: '#f5f0e1', borderRadius: 99, overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${width}%`,
                        background: 'linear-gradient(90deg, #d4af37, #92400e)',
                        borderRadius: 99,
                        transition: 'width 0.45s ease',
                      }}
                    />
                  </div>
                  {nextVal !== null && stageVal > 0 && (
                    <div style={{ fontSize: 10.5, color: '#64748b', marginTop: 3, fontWeight: 500 }}>
                      <ChevronRight size={10} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 2 }} />
                      {dropPct(stageVal, nextVal)} to next stage
                    </div>
                  )}
                </div>

                <div className="funnel-stage-count-wrap" style={{ minWidth: 54, textAlign: 'right', flexShrink: 0 }}>
                  <span
                    style={{
                      fontSize: 20,
                      fontWeight: 800,
                      color: stageVal > 0 ? '#854d0e' : '#cbd5e1',
                      fontVariantNumeric: 'tabular-nums',
                      lineHeight: 1,
                      display: 'block',
                    }}
                  >
                    {stageVal}
                  </span>
                  <span style={{ fontSize: 10, color: '#64748b', fontWeight: 600 }}>
                    {maxValue > 0 ? Math.round((stageVal / maxValue) * 100) : 0}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Canonical Stage Cards Grid (Pure White & Gold) ────────── */}
      <div
        className="stage-cards-auto-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(152px, 1fr))',
          gap: 12,
        }}
      >
        {FUNNEL_STAGES.map((stage) => {
          const val = funnelData[stage.key] ?? 0;
          const Icon = stage.icon;
          return (
            <div
              key={stage.key}
              style={{
                background: '#ffffff',
                border: '1px solid #e9e0c9',
                borderRadius: 12,
                padding: '14px 16px',
              }}
            >
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  background: '#fffbeb',
                  border: '1px solid #e9e0c9',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 8,
                }}
              >
                <Icon size={15} style={{ color: val > 0 ? '#b8860b' : '#94a3b8' }} />
              </div>
              <div
                style={{
                  fontSize: 24,
                  fontWeight: 900,
                  color: val > 0 ? '#854d0e' : '#cbd5e1',
                  lineHeight: 1,
                  marginBottom: 4,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {val}
              </div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#0f172a', lineHeight: 1.3 }}>
                {stage.label}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Single Authoritative Candidates Table ─────────────────── */}
      {showCandidates && (
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e9e0c9',
            borderRadius: 14,
            overflow: 'hidden',
            boxShadow: '0 1px 3px rgba(184, 134, 11, 0.06)',
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: '16px 20px',
              borderBottom: '1px solid #e9e0c9',
              background: '#fffdf7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <UserCheck size={17} style={{ color: '#b8860b' }} />
              </div>
              <div>
                <div style={{ fontWeight: 800, fontSize: 15, color: '#854d0e' }}>{tableHeading}</div>
                <div style={{ fontSize: 12, color: '#475569' }}>{tableSubtitle}</div>
              </div>
            </div>
            <span
              style={{
                padding: '4px 12px',
                borderRadius: 99,
                background: '#b8860b',
                color: '#ffffff',
                fontSize: 12,
                fontWeight: 800,
                whiteSpace: 'nowrap',
              }}
            >
              {candidatesLoading ? '…' : `${readyCandidates.length} candidate${readyCandidates.length === 1 ? '' : 's'}`}
            </span>
          </div>

          {/* Filter bar */}
          <div
            style={{
              padding: '12px 20px',
              borderBottom: '1px solid #f5f0e1',
              display: 'flex',
              gap: 8,
              flexWrap: 'wrap',
              alignItems: 'center',
              background: '#ffffff',
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
              Filter:
            </span>
            {[
              { key: '', label: `All (${summary.totalTargets})` },
              { key: 'coverage_qualified', label: `≥60% Coverage (${summary.coverageQualified})` },
              { key: 'assessment_submitted', label: 'Assessment Submitted' },
              { key: 'evidence_submitted', label: 'Evidence Submitted' },
              { key: 'pending_review', label: `Pending Review (${summary.pendingReview})` },
              { key: 'shortlisted', label: `Shortlisted (${summary.shortlisted})` },
            ].map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => loadCandidates(f.key)}
                className={`btn btn-xs ${activeFilter === f.key ? 'btn-gold' : 'btn-secondary'}`}
                style={{ fontSize: 11, whiteSpace: 'nowrap' }}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Table / Empty / Mobile */}
          {candidatesLoading ? (
            <div style={{ padding: 36, textAlign: 'center' }}>
              <div className="spinner" style={{ margin: '0 auto' }} />
            </div>
          ) : readyCandidates.length === 0 ? (
            <div style={{ padding: '40px 24px', textAlign: 'center' }}>
              <Users size={32} style={{ color: '#d4af37', margin: '0 auto 10px' }} />
              <div style={{ fontSize: 14.5, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>
                No candidates match this view
              </div>
              <div style={{ fontSize: 12.5, color: '#64748b', maxWidth: 420, margin: '0 auto' }}>
                {activeFilter
                  ? 'Try switching filters to view all targeted candidates for this vacancy.'
                  : 'Candidates appear here once they create a Target for this vacancy.'}
              </div>
            </div>
          ) : (
            <>
              <div className="desktop-table-only" style={{ overflowX: 'auto', width: '100%' }}>
                <table style={{ width: '100%', minWidth: 860, borderCollapse: 'collapse', tableLayout: 'auto' }}>
                  <thead>
                    <tr style={{ background: '#fffdf7', borderBottom: '1px solid #e9e0c9' }}>
                      {['Candidate', 'Coverage', 'Assessment', 'Evidence', 'Last Activity', 'Decision', 'Action'].map((h) => (
                        <th
                          key={h}
                          style={{
                            padding: '10px 12px',
                            textAlign: 'left',
                            fontSize: 11,
                            fontWeight: 700,
                            color: '#64748b',
                            textTransform: 'uppercase',
                            letterSpacing: '0.4px',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {readyCandidates.map((c) => {
                      const info = displayCandidateName(c);
                      const decision = (c.recruiter_decision || 'PENDING_REVIEW').toUpperCase();
                      const badge = getDecisionBadgeStyle(decision);
                      const validMoves = allowedNext(decision);
                      const covColor = c.coverage_pct >= 60 ? '#854d0e' : '#b91c1c';
                      const covBar = c.coverage_pct >= 60 ? '#b8860b' : '#dc2626';

                      return (
                        <tr key={c.target_id || c.candidate_id} style={{ borderBottom: '1px solid #f5f0e1' }}>
                          <td style={{ padding: '12px 12px', minWidth: 180 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, color: '#0f172a' }}>
                              {info.isHidden && <EyeOff size={12} style={{ color: '#b8860b', flexShrink: 0 }} />}
                              <span>{info.primary}</span>
                            </div>
                            <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{info.secondary}</div>
                          </td>
                          <td style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                              <div style={{ height: 5, width: 52, background: '#f5f0e1', borderRadius: 99, overflow: 'hidden' }}>
                                <div style={{ height: '100%', width: `${Math.min(100, c.coverage_pct)}%`, background: covBar, borderRadius: 99 }} />
                              </div>
                              <span style={{ fontSize: 12.5, fontWeight: 800, color: covColor }}>
                                {Math.round(c.coverage_pct)}%
                              </span>
                            </div>
                          </td>
                          <td style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 700,
                                padding: '3px 8px',
                                borderRadius: 6,
                                background: '#fffdf7',
                                border: '1px solid #e9e0c9',
                                color: '#475569',
                              }}
                            >
                              {c.assessment_status || 'Not Started'}
                              {c.assessment_score != null ? ` · ${c.assessment_score}%` : ''}
                            </span>
                          </td>
                          <td style={{ padding: '12px 12px', fontSize: 12.5, color: '#0f172a', whiteSpace: 'nowrap' }}>
                            {c.evidence_count || 0}{' '}
                            <span style={{ fontSize: 11, color: '#64748b' }}>
                              ({c.evidence_approved_count || 0} approved)
                            </span>
                          </td>
                          <td style={{ padding: '12px 12px', fontSize: 12, color: '#475569', whiteSpace: 'nowrap' }}>
                            {c.last_activity_at
                              ? new Date(c.last_activity_at).toLocaleDateString('en-GB', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                })
                              : '—'}
                          </td>
                          <td style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                fontSize: 10.5,
                                fontWeight: 800,
                                padding: '3px 8px',
                                borderRadius: 6,
                                background: badge.bg,
                                color: badge.color,
                                border: `1px solid ${badge.border}`,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {decision.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <Link
                                href={`/company/vacancies/${vacancyId}/candidates/${c.target_id}`}
                                className="btn btn-secondary btn-xs"
                                style={{
                                  textDecoration: 'none',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  whiteSpace: 'nowrap',
                                  fontSize: 11,
                                }}
                              >
                                <ExternalLink size={11} /> Review
                              </Link>
                              {validMoves.length > 0 && (
                                <select
                                  aria-label={`Change decision for ${info.primary}`}
                                  defaultValue=""
                                  disabled={decidingTargetId === c.target_id}
                                  onChange={(e) => {
                                    const nextVal = e.target.value;
                                    e.target.value = '';
                                    if (nextVal) handleDecision(c.target_id, nextVal);
                                  }}
                                  style={{
                                    fontSize: 11,
                                    padding: '4px 6px',
                                    borderRadius: 6,
                                    border: '1px solid #e9e0c9',
                                    background: '#ffffff',
                                    color: '#0f172a',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <option value="">Move to…</option>
                                  {validMoves.map((move) => (
                                    <option key={move} value={move}>
                                      {DECISION_LABELS[move] || move.replace(/_/g, ' ')}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards (<768px) */}
              <div className="mobile-cards-only" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {readyCandidates.map((c) => {
                  const info = displayCandidateName(c);
                  const decision = (c.recruiter_decision || 'PENDING_REVIEW').toUpperCase();
                  const badge = getDecisionBadgeStyle(decision);
                  const validMoves = allowedNext(decision);
                  const covColor = c.coverage_pct >= 60 ? '#854d0e' : '#b91c1c';

                  return (
                    <div
                      key={c.target_id || c.candidate_id}
                      style={{
                        padding: 14,
                        borderRadius: 10,
                        border: '1px solid #e9e0c9',
                        background: '#fffdf7',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13.5, color: '#0f172a' }}>
                            {info.isHidden && <EyeOff size={12} style={{ color: '#b8860b' }} />}
                            <span>{info.primary}</span>
                          </div>
                          <div style={{ fontSize: 11.5, color: '#64748b', wordBreak: 'break-all' }}>{info.secondary}</div>
                        </div>
                        <span style={{ fontSize: 12.5, fontWeight: 800, color: covColor, whiteSpace: 'nowrap' }}>
                          {Math.round(c.coverage_pct)}%
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: 11.5, color: '#475569' }}>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: 6,
                            background: badge.bg,
                            color: badge.color,
                            border: `1px solid ${badge.border}`,
                          }}
                        >
                          {decision.replace(/_/g, ' ')}
                        </span>
                        <span>· {c.assessment_status || 'Not Started'}</span>
                        <span>· {c.evidence_count || 0} evidence</span>
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <Link
                          href={`/company/vacancies/${vacancyId}/candidates/${c.target_id}`}
                          className="btn btn-secondary btn-sm"
                          style={{ textDecoration: 'none', flex: '1 1 120px', justifyContent: 'center' }}
                        >
                          <ExternalLink size={12} /> Review
                        </Link>
                        {validMoves.length > 0 && (
                          <select
                            defaultValue=""
                            disabled={decidingTargetId === c.target_id}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              e.target.value = '';
                              if (nextVal) handleDecision(c.target_id, nextVal);
                            }}
                            style={{
                              flex: '1 1 130px',
                              fontSize: 12,
                              padding: '6px 8px',
                              borderRadius: 8,
                              border: '1px solid #e9e0c9',
                              background: '#ffffff',
                            }}
                          >
                            <option value="">Move to…</option>
                            {validMoves.map((move) => (
                              <option key={move} value={move}>
                                {DECISION_LABELS[move] || move.replace(/_/g, ' ')}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Shared Readiness Modules (Identical across both routes) ─ */}
      <InterestedCandidatesPanel vacancyId={vacancyId} />
      <ExplainableShortlistPanel vacancyId={vacancyId} />
      <PilotFeedbackCard vacancyId={vacancyId} />
      <RequirementCalibrator vacancyId={vacancyId} />

      {showValueExplainer && (
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e9e0c9',
            borderRadius: 12,
            padding: '20px 24px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                background: '#fffbeb',
                border: '1px solid #fde68a',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <BarChart3 size={16} style={{ color: '#b8860b' }} />
            </div>
            <div style={{ fontWeight: 800, fontSize: 14.5, color: '#0f172a' }}>
              Why this funnel saves recruiter screening time
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            {[
              {
                title: 'Without GenuAI',
                desc: 'Recruiters sift through hundreds of unverified resumes without knowing who genuinely prepared. Screening is slow and keyword-biased.',
                color: '#b91c1c',
                bg: '#fef2f2',
                border: '#fecaca',
              },
              {
                title: 'With GenuAI',
                desc: 'Candidates demonstrate competency via targeted practice, official assessments, and verifiable evidence before recruiter review.',
                color: '#854d0e',
                bg: '#fffbeb',
                border: '#fde68a',
              },
              {
                title: 'Measurable Efficiency',
                desc: `Your team reviews only the ${funnelData.coverageQualified} candidate${funnelData.coverageQualified === 1 ? '' : 's'} meeting verified role criteria, saving substantial evaluation time.`,
                color: '#92400e',
                bg: '#fffdf7',
                border: '#e9e0c9',
              },
            ].map(({ title, desc, color, bg, border }) => (
              <div key={title} style={{ background: bg, border: `1px solid ${border}`, borderRadius: 8, padding: '14px 16px' }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color, marginBottom: 4 }}>{title}</div>
                <div style={{ fontSize: 12, color: '#475569', lineHeight: 1.5 }}>{desc}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {rejectTargetId && (
        <RejectReasonDialog
          onCancel={() => setRejectTargetId(null)}
          onConfirm={(reasons) => {
            const id = rejectTargetId;
            setRejectTargetId(null);
            submitDecision(id, 'REJECTED', reasons);
          }}
        />
      )}
    </div>
  );
}
