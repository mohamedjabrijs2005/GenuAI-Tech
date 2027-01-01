'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/PageHeader';
import { useRouter } from 'next/navigation';
import {
  Compass,
  FileCheck,
  CheckCircle2,
  Clock,
  ChevronRight,
  Target,
  Shield,
  Calendar,
  AlertCircle,
  ArrowRight,
  BookOpen,
  User,
  Info,
  RefreshCw,
  Sparkles,
  Building2,
  MapPin,
  Briefcase,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import toast from 'react-hot-toast';
import RecommendedRolesPanel from '@/components/candidate/RecommendedRolesPanel';
import JobAlertsPanel from '@/components/candidate/JobAlertsPanel';
import SkillLedgerPanel from '@/components/candidate/SkillLedgerPanel';
import PassportCard from '@/components/candidate/PassportCard';
import RejectionFeedbackCard from '@/components/candidate/RejectionFeedbackCard';
import WhatWouldChangePanel from '@/components/candidate/WhatWouldChangePanel';

interface DashboardData {
  candidate: any;
  profileCompletion: {
    percentage: number;
    completedCount: number;
    totalCount: number;
    items: Array<{ key: string; label: string; completed: boolean }>;
    missingItems: string[];
  };
  activeTargetsCount: number;
  publishedVacanciesCount: number;
  evidenceAwaitingActionCount: number;
  upcomingSchedule: any;
  actionRequired: Array<{
    id: string;
    title: string;
    description: string;
    link: string;
    priority: 'HIGH' | 'MEDIUM' | 'LOW';
  }>;
  targets: any[];
  recentActivity: any[];
}

export default function CandidateDashboardPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [vacancies, setVacancies] = useState<any[]>([]);
  const [interests, setInterests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastSyncTime, setLastSyncTime] = useState<string>('');
  const [actionInProgressId, setActionInProgressId] = useState<string | null>(null);

  const loadAll = () => {
    setLoading(true);
    setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));

    Promise.all([
      api.get('/candidate-portal/dashboard'),
      api.get('/candidate-portal/vacancies').catch(() => ({ data: { vacancies: [] } })),
      api.get('/candidate/interests').catch(() => ({ data: { interests: [] } })),
    ])
      .then(([dashRes, vacRes, intRes]) => {
        setData(dashRes.data);
        setVacancies(vacRes.data?.vacancies || []);
        setInterests(intRes.data?.interests || []);
      })
      .catch((err) => {
        console.error('Failed to load candidate dashboard metrics:', err);
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleExpressInterest = async (vacancyId: string) => {
    setActionInProgressId(vacancyId);
    try {
      await api.post(`/candidate/vacancies/${vacancyId}/interest`);
      toast.success('Interest expressed successfully!');
      loadAll();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to express interest');
    } finally {
      setActionInProgressId(null);
    }
  };

  const handleCreateTarget = async (vacancyId: string) => {
    setActionInProgressId(vacancyId);
    try {
      const res = await api.post('/candidate-portal/targets', { vacancyId });
      const newTargetId = res.data?.target?.id;
      toast.success('Target workspace created!');
      if (newTargetId) {
        router.push(`/candidate/targets/${newTargetId}`);
      } else {
        router.push('/candidate/targets');
      }
    } catch (err: any) {
      if (err.response?.status === 409 && err.response?.data?.targetId) {
        router.push(`/candidate/targets/${err.response.data.targetId}`);
      } else {
        toast.error(err.response?.data?.error || 'Failed to create target');
        setActionInProgressId(null);
      }
    }
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };

  const candidateFirstName = user?.firstName || data?.candidate?.first_name || 'Candidate';

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '50vh' }}>
        <div style={{ textAlign: 'center' }}>
          <div className="spinner" style={{ margin: '0 auto 12px' }} />
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Loading your recruitment workspace…</div>
        </div>
      </div>
    );
  }

  const completionPct = data?.profileCompletion?.percentage || 0;
  const activeTargets = (data?.targets || []).filter((t: any) => !['WITHDRAWN', 'CLOSED'].includes(t.target_status));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>

      {/* ── Hero Banner ── */}
      <div style={{
        background: '#ffffff',
        borderRadius: 12,
        padding: '24px 28px',
        border: '1px solid var(--border)',
        boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
        gap: 20,
      }}>
        <div>
          <PageHeader
            style={{ marginBottom: 0 }}
            badge={
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  padding: '3px 10px', borderRadius: 99,
                  background: '#f1f5f9', border: '1px solid #e2e8f0',
                  fontSize: 10.5, fontWeight: 700, color: '#b45309', letterSpacing: '0.5px',
                  textTransform: 'uppercase',
                }}>
                  <Shield size={11} style={{ color: '#b45309' }} />
                  Private Career Workspace
                </span>
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#b8860b', display: 'inline-block' }} />
                  Connected · {lastSyncTime}
                </span>
              </div>
            }
            title={`${getGreeting()}, ${candidateFirstName}`}
            subtitle="Your private recruitment workspace — understand role requirements, submit requirement-linked evidence, and track human recruiter review."
            subtitleStyle={{ maxWidth: 600, lineHeight: 1.6 }}
          />
        </div>

      </div>

      {/* ── Stats Grid ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>

        {/* Active Targets */}
        <Link href="/candidate/targets" style={{ textDecoration: 'none', color: 'inherit' }}>
          <div className="card" style={{ padding: '20px 22px', transition: 'transform 0.15s, box-shadow 0.15s', cursor: 'pointer' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.6px' }}>
                Active Targets
              </span>
              <div style={{
                width: 34, height: 34, borderRadius: 8,
                background: '#f1f5f9', color: '#b45309',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <Target size={17} />
              </div>
            </div>
            <div style={{ fontSize: 30, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4, lineHeight: 1 }}>
              {data?.activeTargetsCount || 0}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>Independent vacancy workspaces</span>
              <ArrowRight size={12} style={{ marginLeft: 'auto', color: '#b45309' }} />
            </div>
          </div>
        </Link>

        {/* Published Vacancies */}
        <Link href="/candidate/vacancies" style={{ textDecoration: 'none', color: 'inherit' }}>
          <div className="card" style={{ padding: '20px 22px', transition: 'transform 0.15s, box-shadow 0.15s', cursor: 'pointer' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.6px' }}>
                Open Vacancies
              </span>
              <div style={{
                width: 34, height: 34, borderRadius: 8,
                background: '#f1f5f9', color: '#b45309',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <Compass size={17} />
              </div>
            </div>
            <div style={{ fontSize: 30, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4, lineHeight: 1 }}>
              {data?.publishedVacanciesCount || 0}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>From approved verified employers</span>
              <ArrowRight size={12} style={{ marginLeft: 'auto', color: '#b45309' }} />
            </div>
          </div>
        </Link>

        {/* Evidence Awaiting Action */}
        <Link
          href={activeTargets.length > 0 ? `/candidate/targets/${activeTargets[0].target_id}/evidence` : '/candidate/targets'}
          style={{ textDecoration: 'none', color: 'inherit' }}
        >
          <div className="card" style={{ padding: '20px 22px', transition: 'transform 0.15s, box-shadow 0.15s', cursor: 'pointer' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.6px' }}>
                Evidence Pending
              </span>
              <div style={{
                width: 34, height: 34, borderRadius: 8,
                background: '#f1f5f9', color: '#b45309',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <FileCheck size={17} />
              </div>
            </div>
            <div style={{ fontSize: 30, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4, lineHeight: 1 }}>
              {data?.evidenceAwaitingActionCount || 0}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>Drafts or more info requested</span>
              <ArrowRight size={12} style={{ marginLeft: 'auto', color: '#b45309' }} />
            </div>
          </div>
        </Link>

        {/* Upcoming Schedule */}
        <div className="card" style={{ padding: '20px 22px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.6px' }}>
              Upcoming Schedule
            </span>
            <div style={{
              width: 34, height: 34, borderRadius: 8,
              background: '#f1f5f9', color: '#b45309',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Calendar size={17} />
            </div>
          </div>
          {data?.upcomingSchedule ? (
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
                {data.upcomingSchedule.vacancy_title}
              </div>
              <div style={{ fontSize: 12, color: '#b45309', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                <Clock size={12} />
                <span>
                  {new Date(data.upcomingSchedule.scheduled_at).toLocaleDateString()} at{' '}
                  {new Date(data.upcomingSchedule.scheduled_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            </div>
          ) : (
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>
                No upcoming events
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                Interviews will appear here when scheduled
              </div>
            </div>
          )}
        </div>
      </div>

      <RecommendedRolesPanel />
      <JobAlertsPanel />
      <RejectionFeedbackCard />
        <PassportCard />
        <SkillLedgerPanel />
      <WhatWouldChangePanel />

      {/* ── Action Required ── */}
      <div className="card" style={{ padding: '20px 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <AlertCircle size={17} style={{ color: 'var(--warning)', flexShrink: 0 }} />
          <h2 style={{ fontSize: 15, fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
            Action Required
          </h2>
          <span style={{
            fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 99,
            background: 'var(--warning-bg)', color: '#92400e', border: '1px solid var(--warning-border)',
          }}>
            {data?.actionRequired?.length || 0} item{(data?.actionRequired?.length || 0) !== 1 ? 's' : ''}
          </span>
        </div>

        {data?.actionRequired && data.actionRequired.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {data.actionRequired.map((act) => (
              <div key={act.id} style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: '12px 16px', borderRadius: 10, flexWrap: 'wrap', gap: 12,
                background: act.priority === 'HIGH' ? 'var(--warning-bg)' : 'var(--surface-container-low)',
                border: act.priority === 'HIGH' ? '1px solid var(--warning-border)' : '1px solid var(--border)',
              }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 2 }}>
                    {act.title}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{act.description}</div>
                </div>
                <Link
                  href={act.link}
                  className="btn btn-primary"
                  style={{ fontSize: 12, padding: '6px 14px', textDecoration: 'none', flexShrink: 0 }}
                >
                  Take Action
                </Link>
              </div>
            ))}
          </div>
        ) : (
          <div style={{
            padding: '14px 16px', background: 'var(--success-bg)', borderRadius: 8,
            border: '1px solid var(--success-border)', fontSize: 13, color: '#78350f',
            display: 'flex', alignItems: 'center', gap: 8,
          }}>
            <CheckCircle2 size={16} />
            <span>All requirements and profile items are up to date. Explore new vacancies or review submitted evidence.</span>
          </div>
        )}
      </div>

      {/* ── Published Vacancies & Opportunities ── */}
      <div className="card" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18, flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <h2 style={{ fontSize: 16, fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                Discover Verified Vacancies
              </h2>
              <span style={{
                fontSize: 10.5, fontWeight: 700, padding: '2px 8px', borderRadius: 99,
                background: '#fffbeb', color: '#78350f', border: '1px solid #fde68a',
                textTransform: 'uppercase', letterSpacing: '0.5px',
              }}>
                Live Roles
              </span>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Explore vacancies published by approved companies. Express interest to notify employers and unlock your target preparation workspace.
            </div>
          </div>
          <Link
            href="/candidate/vacancies"
            className="btn btn-secondary"
            style={{ fontSize: 12, padding: '6px 14px', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <span>View All ({vacancies.length})</span>
            <ArrowRight size={13} />
          </Link>
        </div>

        {vacancies.length > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 310px), 1fr))', gap: 16 }}>
            {vacancies.slice(0, 4).map((v) => {
              const isTargeted = (data?.targets || []).some((t: any) => t.vacancy_id === v.id && !['WITHDRAWN', 'CLOSED'].includes(t.target_status));
              const hasInterest = interests.some((i: any) => i.vacancy_id === v.id && i.interest_status === 'EXPRESSED');
              const inProgress = actionInProgressId === v.id;

              return (
                <div
                  key={v.id}
                  style={{
                    borderRadius: 12,
                    border: isTargeted ? '1px solid #bfdbfe' : hasInterest ? '1px solid #e2e8f0' : '1px solid var(--border)',
                    background: isTargeted ? '#f8faff' : hasInterest ? '#fffdf7' : 'var(--surface-container-low)',
                    padding: '18px 20px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 14,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 6, background: '#f1f5f9', color: '#475569' }}>
                        {v.department_name || 'Engineering'}
                      </span>
                      {isTargeted ? (
                        <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Target size={11} /> Target Active
                        </span>
                      ) : hasInterest ? (
                        <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: '#f1f5f9', color: '#334155', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Sparkles size={11} /> Interested
                        </span>
                      ) : null}
                    </div>

                    <h3 style={{ fontSize: 15, fontWeight: 800, margin: '0 0 4px', color: 'var(--text-primary)' }}>
                      <Link href={`/candidate/vacancies/${v.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                        {v.title}
                      </Link>
                    </h3>

                    <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--primary)', marginBottom: 8 }}>
                      {v.company_name}
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 11.5, color: '#64748b' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                        <MapPin size={12} /> {v.location || 'Remote'}
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                        <Briefcase size={12} /> {v.experience_level || 'Mid'}
                      </span>
                    </div>
                  </div>

                  <div style={{ borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <Link
                      href={`/candidate/vacancies/${v.id}`}
                      style={{ fontSize: 12, color: 'var(--text-secondary)', textDecoration: 'none', fontWeight: 600 }}
                    >
                      View Details
                    </Link>

                    {isTargeted ? (
                      <Link
                        href={`/candidate/targets`}
                        className="btn btn-secondary"
                        style={{ fontSize: 11.5, padding: '5px 12px', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 4 }}
                      >
                        <span>Target Workspace</span>
                        <ArrowRight size={11} />
                      </Link>
                    ) : hasInterest ? (
                      <button
                        onClick={() => handleCreateTarget(v.id)}
                        disabled={inProgress}
                        className="btn btn-gold"
                        style={{ fontSize: 11.5, padding: '5px 14px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}
                      >
                        <Target size={12} />
                        <span>{inProgress ? 'Creating...' : 'Create Target'}</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => handleExpressInterest(v.id)}
                        disabled={inProgress}
                        className="btn btn-gold"
                        style={{ fontSize: 11.5, padding: '5px 14px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}
                      >
                        <Sparkles size={12} />
                        <span>{inProgress ? 'Recording...' : 'Express Interest'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: '36px 20px', background: 'var(--surface-container-low)', borderRadius: 10, border: '1px solid var(--border)' }}>
            <Compass size={32} style={{ color: 'var(--text-muted)', margin: '0 auto 10px', display: 'block' }} />
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
              No published vacancies are currently available.
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 440, margin: '0 auto', lineHeight: 1.5 }}>
              Verified employer requisitions will appear here as soon as they are approved and published. Check back soon.
            </p>
          </div>
        )}
      </div>

      {/* ── My Targets Table ── */}
      <div className="card" style={{ padding: '20px 24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 15, fontWeight: 800, margin: '0 0 3px', color: 'var(--text-primary)' }}>
              My Targets
            </h2>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Each target has its own isolated requirements, evidence, coverage, and company visibility boundary.
            </div>
          </div>
          <Link
            href="/candidate/vacancies"
            className="btn btn-primary"
            style={{ fontSize: 12.5, padding: '7px 16px', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <Compass size={14} />
            <span>Target New Vacancy</span>
          </Link>
        </div>

        {data?.targets && data.targets.length > 0 ? (
          <div className="table-responsive">
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>Vacancy & Company</th>
                  <th>Status</th>
                  <th>Coverage</th>
                  <th>Targeted</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.targets.map((t: any) => {
                  const isWithdrawn = t.target_status === 'WITHDRAWN';
                  const supported = t.supported_count || 0;
                  const total = t.total_requirements || t.requirements_count || 0;
                  const pct = total > 0 ? Math.round((supported / total) * 100) : 0;

                  const statusColor = t.target_status === 'UNDER_REVIEW'
                    ? { bg: 'var(--warning-bg)', color: '#92400e', border: 'var(--warning-border)' }
                    : t.target_status === 'WITHDRAWN'
                    ? { bg: 'var(--surface-container-low)', color: 'var(--text-muted)', border: 'var(--border)' }
                    : t.target_status === 'INTERVIEW'
                    ? { bg: '#dbeafe', color: '#1d4ed8', border: '#bfdbfe' }
                    : { bg: 'var(--brand-subtle)', color: 'var(--primary)', border: 'rgba(184, 134, 11, 0.3)' };

                  return (
                    <tr key={t.target_id} style={{ opacity: isWithdrawn ? 0.6 : 1 }}>
                      <td>
                        <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-primary)' }}>
                          {t.vacancy_title}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                          {t.company_name} · {t.department_name || 'Engineering'} · {t.work_mode || 'Remote'}
                        </div>
                      </td>
                      <td>
                        <span style={{
                          fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 6,
                          background: statusColor.bg, color: statusColor.color,
                          border: `1px solid ${statusColor.border}`,
                          display: 'inline-block',
                        }}>
                          {t.target_status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td>
                        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>
                          {supported}/{total} req.
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <div style={{ flex: 1, height: 4, background: 'var(--border)', borderRadius: 99, overflow: 'hidden', maxWidth: 80 }}>
                            <div style={{
                              width: `${pct}%`, height: '100%',
                              background: pct === 100 ? '#b8860b' : 'var(--primary)',
                              borderRadius: 99,
                            }} />
                          </div>
                          <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 600 }}>{pct}%</span>
                        </div>
                      </td>
                      <td style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {new Date(t.targeted_at).toLocaleDateString()}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <Link
                          href={`/candidate/targets/${t.target_id}`}
                          className="btn btn-secondary"
                          style={{ fontSize: 12, padding: '5px 12px', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          Open <ArrowRight size={12} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: '36px 20px', background: 'var(--surface-container-low)', borderRadius: 10, border: '1px solid var(--border)' }}>
            <Compass size={32} style={{ color: 'var(--text-muted)', margin: '0 auto 10px', display: 'block' }} />
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
              No Active Targets Yet
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 420, margin: '0 auto 16px', lineHeight: 1.6 }}>
              Explore verified published vacancies and create your first target. Each target lets you prepare evidence and track recruiter progress.
            </p>
            <Link href="/candidate/vacancies" className="btn btn-primary" style={{ textDecoration: 'none' }}>
              Explore Published Vacancies
            </Link>
          </div>
        )}
      </div>

      {/* ── Recent Activity ── */}
      <div className="card" style={{ padding: '20px 24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h2 style={{ fontSize: 15, fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
            Recent Activity
          </h2>
          <Link href="/candidate/activity" style={{ fontSize: 12, color: 'var(--primary)', textDecoration: 'none', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 3 }}>
            View all <ArrowRight size={12} />
          </Link>
        </div>

        {data?.recentActivity && data.recentActivity.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {data.recentActivity.map((act: any) => (
              <div key={act.id} style={{
                display: 'flex', alignItems: 'flex-start', gap: 12,
                padding: '10px 14px', borderRadius: 8,
                background: 'var(--surface-container-low)', border: '1px solid var(--border)',
              }}>
                <div style={{
                  width: 7, height: 7, borderRadius: '50%',
                  background: 'var(--primary)', marginTop: 5, flexShrink: 0,
                }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                    {act.reason || act.action.replace(/_/g, ' ')}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                    {act.company_name ? `${act.company_name} · ` : ''}
                    {new Date(act.created_at).toLocaleString()}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', fontStyle: 'italic', padding: '8px 0' }}>
            No recent activity recorded yet.
          </div>
        )}
      </div>

      {/* ── Transparency Callout ── */}
      <div style={{
        padding: '14px 18px', background: 'var(--surface-container-low)',
        borderRadius: 10, border: '1px solid var(--border)',
        display: 'flex', alignItems: 'flex-start', gap: 10,
        fontSize: 12, color: 'var(--text-secondary)',
      }}>
        <Info size={15} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: 1 }} />
        <span>
          <strong style={{ color: 'var(--text-primary)' }}>GenuAI Evaluation Guarantee:</strong>{' '}
          We do not produce opaque AI suitability scores, candidate rankings, or automated decisions. Hiring evaluation is conducted by human recruiters reviewing requirement-linked evidence against published role rubrics.
        </span>
      </div>

    </div>
  );
}
