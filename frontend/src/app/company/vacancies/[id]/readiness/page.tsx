'use client';

import React, { useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { RoleReadinessConsole } from '@/components/features/RoleReadinessConsole';

export default function VacancyReadinessFunnelPage() {
  const params = useParams() as { id: string };
  const vacancyId = params?.id || '';
  const [roleTitle, setRoleTitle] = useState('Role');
  const [refreshKey, setRefreshKey] = useState(0);

  const handleMetaLoaded = useCallback((meta: { roleTitle: string }) => {
    if (meta.roleTitle) setRoleTitle(meta.roleTitle);
  }, []);

  return (
    <div>
      <div className="page-header" style={{ marginBottom: 24 }}>
        <div className="breadcrumbs">
          <Link href="/company/vacancies">Vacancies</Link>
          <span className="breadcrumb-sep">/</span>
          <Link href={`/company/vacancies/${vacancyId}`}>{roleTitle}</Link>
          <span className="breadcrumb-sep">/</span>
          <span className="breadcrumb-current">Role Readiness Funnel</span>
        </div>

        <div className="page-header-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <Link href={`/company/vacancies/${vacancyId}`} className="btn btn-ghost btn-icon" style={{ marginTop: 2 }}>
              <ArrowLeft size={18} />
            </Link>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h1 className="page-title" style={{ margin: 0 }}>Role Readiness Funnel</h1>
                <span
                  style={{
                    padding: '2px 10px',
                    borderRadius: 99,
                    background: '#fffbeb',
                    border: '1px solid #fde68a',
                    fontSize: 11,
                    fontWeight: 700,
                    color: '#92400e',
                  }}
                >
                  LIVE
                </span>
              </div>
              <p className="page-subtitle" style={{ marginTop: 6 }}>
                {roleTitle} — track how candidates move from Target to Hire
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setRefreshKey((k) => k + 1)}
              className="btn btn-secondary btn-sm"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <RefreshCw size={13} />
              Refresh
            </button>
            <Link
              href="/company/readiness"
              className="btn btn-secondary btn-sm"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }}
            >
              Switch Role
            </Link>
          </div>
        </div>
      </div>

      {vacancyId && (
        <RoleReadinessConsole
          vacancyId={vacancyId}
          refreshKey={refreshKey}
          onMetaLoaded={handleMetaLoaded}
          defaultShowCandidates
        />
      )}
    </div>
  );
}
