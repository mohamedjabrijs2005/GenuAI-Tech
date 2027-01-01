'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { RefreshCw, Briefcase, Plus, AlertCircle, ExternalLink } from 'lucide-react';
import { DataService, Vacancy } from '@/lib/dataService';
import { useAuth } from '@/contexts/AuthContext';
import { RoleReadinessConsole } from '@/components/features/RoleReadinessConsole';

export default function RoleReadinessPage() {
  const { company } = useAuth();
  const [vacancies, setVacancies] = useState<Vacancy[]>([]);
  const [selectedVacancyId, setSelectedVacancyId] = useState<string>('');
  const [roleTitle, setRoleTitle] = useState('');
  const [vacanciesLoading, setVacanciesLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    (async () => {
      try {
        const list = await DataService.getVacancies();
        const sortedList = [...list].sort((a, b) => {
          const aPub = a.status === 'published' || a.status === 'verified' || a.raw_status === 'PUBLISHED';
          const bPub = b.status === 'published' || b.status === 'verified' || b.raw_status === 'PUBLISHED';
          if (aPub && !bPub) return -1;
          if (!aPub && bPub) return 1;
          return 0;
        });
        setVacancies(sortedList);
        if (sortedList.length > 0) {
          setSelectedVacancyId(sortedList[0].id);
          setRoleTitle(sortedList[0].title);
        }
      } catch (err) {
        console.error('Failed to load vacancies:', err);
      } finally {
        setVacanciesLoading(false);
      }
    })();
  }, []);

  const handleMetaLoaded = useCallback((meta: { roleTitle: string }) => {
    if (meta.roleTitle) setRoleTitle(meta.roleTitle);
  }, []);

  const companyDisplayName = company?.name || 'Company Workspace';
  const currentVacancy = vacancies.find((v) => v.id === selectedVacancyId);
  const isPublished =
    currentVacancy?.status === 'published' ||
    currentVacancy?.status === 'verified' ||
    currentVacancy?.raw_status === 'PUBLISHED';

  return (
    <div style={{ background: 'var(--surface)', minHeight: '100vh' }}>
      <div className="page-header" style={{ marginBottom: 24 }}>
        <div className="breadcrumbs">
          <Link href="/company">Dashboard</Link>
          <span className="breadcrumb-sep">/</span>
          <span className="breadcrumb-current">Role Readiness Funnel</span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginTop: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1 className="page-title" style={{ margin: 0 }}>
                Company Role Readiness Funnel
              </h1>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '2px 10px',
                  borderRadius: 99,
                  fontSize: 11.5,
                  fontWeight: 700,
                  background: '#fffbeb',
                  color: '#92400e',
                  border: '1px solid #fde68a',
                }}
              >
                {companyDisplayName}
              </span>
            </div>
            <p className="page-subtitle" style={{ marginTop: 6 }}>
              {vacanciesLoading
                ? 'Loading role readiness pipeline…'
                : roleTitle
                ? `${roleTitle} — single source of truth for candidate readiness and decisions`
                : 'Track verified candidate readiness across your active vacancies'}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {vacancies.length > 0 && (
              <>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 700, color: '#475569' }}>
                  <span>Select Role:</span>
                  <select
                    value={selectedVacancyId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedVacancyId(nextId);
                      const found = vacancies.find((v) => v.id === nextId);
                      if (found) setRoleTitle(found.title);
                    }}
                    style={{
                      height: 36,
                      padding: '0 12px',
                      borderRadius: 8,
                      border: '1px solid #e9e0c9',
                      background: '#ffffff',
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: '#0f172a',
                      minWidth: 200,
                      maxWidth: 320,
                    }}
                  >
                    {vacancies.map((v) => {
                      const isPub = v.status === 'published' || v.status === 'verified' || v.raw_status === 'PUBLISHED';
                      return (
                        <option key={v.id} value={v.id}>
                          {v.title} {isPub ? '(Active)' : `(${v.raw_status || v.status || 'Draft'})`}
                        </option>
                      );
                    })}
                  </select>
                </label>

                <button
                  type="button"
                  onClick={() => setRefreshKey((k) => k + 1)}
                  className="btn btn-secondary btn-sm"
                  style={{ height: 36, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <RefreshCw size={13} />
                  <span>Refresh</span>
                </button>

                {selectedVacancyId && (
                  <Link
                    href={`/company/vacancies/${selectedVacancyId}/readiness`}
                    className="btn btn-secondary btn-sm"
                    style={{ height: 36, display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }}
                  >
                    <ExternalLink size={13} />
                    <span>Open Role View</span>
                  </Link>
                )}
              </>
            )}

            <Link
              href="/company/vacancies"
              className="btn btn-gold btn-sm"
              style={{ height: 36, display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }}
            >
              <Plus size={14} />
              <span>Manage Vacancies</span>
            </Link>
          </div>
        </div>
      </div>

      {vacanciesLoading ? (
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
            minHeight: 300,
          }}
        >
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: '50%',
              border: '3px solid #e9e0c9',
              borderTopColor: '#b8860b',
              animation: 'spin 0.8s linear infinite',
              marginBottom: 12,
            }}
          />
          <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>Loading Vacancies…</div>
        </div>
      ) : vacancies.length === 0 ? (
        <div
          style={{
            background: '#ffffff',
            borderRadius: 14,
            border: '1px solid #e9e0c9',
            padding: '48px 32px',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 12,
              background: '#fffbeb',
              border: '1px solid #fde68a',
              color: '#b8860b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
            }}
          >
            <Briefcase size={26} />
          </div>
          <h2 style={{ fontSize: 20, fontWeight: 800, color: '#0f172a', marginBottom: 8 }}>
            No Vacancies Created Yet
          </h2>
          <p style={{ fontSize: 14, color: '#475569', maxWidth: 520, margin: '0 auto 24px', lineHeight: 1.5 }}>
            Create your first vacancy to start tracking candidate preparation, assessments, evidence, and recruiter readiness for {companyDisplayName}.
          </p>
          <Link href="/company/vacancies" className="btn btn-gold" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Plus size={16} />
            <span>Create First Vacancy</span>
          </Link>
        </div>
      ) : (
        <>
          {currentVacancy && !isPublished && (
            <div
              style={{
                marginBottom: 20,
                padding: '14px 18px',
                borderRadius: 12,
                border: '1px solid #fde68a',
                background: '#fffbeb',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
                fontSize: 12.5,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <AlertCircle size={16} style={{ color: '#92400e', flexShrink: 0 }} />
                <div>
                  <span style={{ fontWeight: 700, color: '#78350f' }}>
                    &ldquo;{currentVacancy.title}&rdquo; is currently in {currentVacancy.raw_status || currentVacancy.status || 'DRAFT'} status.
                  </span>
                  <div style={{ color: '#92400e', marginTop: 2 }}>
                    Candidates begin targeting this role once verified and published.
                  </div>
                </div>
              </div>
              <Link href="/company/vacancies" className="btn btn-secondary btn-sm" style={{ textDecoration: 'none' }}>
                View Vacancies
              </Link>
            </div>
          )}

          {selectedVacancyId && (
            <RoleReadinessConsole
              vacancyId={selectedVacancyId}
              refreshKey={refreshKey}
              onMetaLoaded={handleMetaLoaded}
              showValueExplainer
              defaultShowCandidates
            />
          )}
        </>
      )}
    </div>
  );
}
