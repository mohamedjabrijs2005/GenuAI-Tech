'use client';

import React, { use } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { V1CoverageTable } from '@/components/features/V1CoverageTable';
import { ExplainableShortlistPanel } from '@/components/features/ExplainableShortlistPanel';

const showLegacyShortlist = process.env.NEXT_PUBLIC_FEATURE_V1_ONLY === 'false';

export default function VacancyShortlistPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <PageHeader
        style={{ marginBottom: 0 }}
        breadcrumbs={
          <div className="breadcrumbs">
            <Link href="/company/vacancies">Vacancies</Link>
            <span className="breadcrumb-sep">/</span>
            <Link href={`/company/vacancies/${id}`}>Vacancy Details</Link>
            <span className="breadcrumb-sep">/</span>
            <span className="breadcrumb-current">Candidate Coverage</span>
          </div>
        }
        title="Candidate Evidence Coverage"
        subtitle="Review each candidate's verified and pending proof against must-have requirements and record decisions with a mandatory reason."
        action={
          <Link href={`/company/vacancies/${id}`} className="btn btn-secondary btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <ArrowLeft size={14} /> Back to Vacancy
          </Link>
        }
      />

      <V1CoverageTable vacancyId={id} />
      {showLegacyShortlist && <ExplainableShortlistPanel vacancyId={id} />}
    </div>
  );
}
