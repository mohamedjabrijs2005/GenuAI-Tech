'use client';

import React, { use } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { ExplainableShortlistPanel } from '@/components/features/ExplainableShortlistPanel';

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
            <span className="breadcrumb-current">Ranked Shortlist</span>
          </div>
        }
        title="Ranked Vacancy Shortlist"
        subtitle="Candidates ranked by verified, assessed, and claimed skill proof with explainable evidence and auditable rank overrides."
        action={
          <Link href={`/company/vacancies/${id}`} className="btn btn-secondary btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <ArrowLeft size={14} /> Back to Vacancy
          </Link>
        }
      />

      <ExplainableShortlistPanel vacancyId={id} />
    </div>
  );
}
