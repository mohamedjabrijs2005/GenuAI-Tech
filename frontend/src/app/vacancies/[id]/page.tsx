import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { fetchPublicVacancy, formatLabel } from '../lib';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const v = await fetchPublicVacancy(id);
  if (!v || v === 'error') return { title: 'Vacancy | GenuAI Technologies' };
  const description = `${v.title} at ${v.company_name}${v.location ? `, ${v.location}` : ''}. Requirements: ${v.requirements.join(', ')}.`;
  return {
    title: `${v.title} at ${v.company_name} | GenuAI Technologies`,
    description: description.slice(0, 300),
    alternates: { canonical: `/vacancies/${v.id}` },
  };
}

export default async function VacancyDetailPage({ params }: Props) {
  const { id } = await params;
  const v = await fetchPublicVacancy(id);
  if (v === null) notFound();

  if (v === 'error') {
    return (
      <main style={{ padding: 48, fontFamily: 'Inter, sans-serif' }}>
        <p>This vacancy is temporarily unavailable. <Link href="/vacancies">Back to vacancies</Link></p>
      </main>
    );
  }

  const description = `${v.title} at ${v.company_name}. ${
    v.requirements.length ? `Requirements: ${v.requirements.join(', ')}.` : ''
  }`;

  const jobPostingLd = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: v.title,
    description,
    datePosted: v.published_at ?? undefined,
    validThrough: v.closing_date ?? undefined,
    employmentType: v.employment_type ? v.employment_type.toUpperCase().replace(/ /g, '_') : undefined,
    hiringOrganization: { '@type': 'Organization', name: v.company_name },
    jobLocation: v.location ? { '@type': 'Place', address: v.location } : undefined,
    jobLocationType: v.work_mode?.toLowerCase() === 'remote' ? 'TELECOMMUTE' : undefined,
  };

  return (
    <main style={{ minHeight: '100vh', background: '#fafaf9', padding: '48px 20px', fontFamily: 'Inter, sans-serif' }}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jobPostingLd).replace(/</g, '\\u003c') }}
      />
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <Link href="/vacancies" style={{ fontSize: 13, color: '#64748b', textDecoration: 'none' }}>← All vacancies</Link>
        <h1 style={{ fontSize: 32, fontWeight: 900, color: '#0f172a', margin: '16px 0 6px' }}>{v.title}</h1>
        <p style={{ fontSize: 16, color: '#475569', margin: 0 }}>
          {v.company_name}{v.department_name ? ` · ${v.department_name}` : ''}
        </p>

        <div style={{ fontSize: 14, color: '#64748b', marginTop: 14, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          {v.location && <span>{v.location}</span>}
          {v.work_mode && <span>{formatLabel(v.work_mode)}</span>}
          {v.employment_type && <span>{formatLabel(v.employment_type)}</span>}
          {v.experience_level && <span>{formatLabel(v.experience_level)} level</span>}
          {v.salary_range && <span>{v.salary_range}</span>}
          {v.closing_date && <span>Closes {new Date(v.closing_date).toLocaleDateString('en-IN')}</span>}
        </div>

        {v.requirements.length > 0 && (
          <section style={{ marginTop: 32 }}>
            <h2 style={{ fontSize: 18, fontWeight: 800, color: '#0f172a' }}>Requirements</h2>
            <ul style={{ paddingLeft: 20, color: '#334155', lineHeight: 1.8 }}>
              {v.requirements.map((r) => <li key={r}>{r}</li>)}
            </ul>
          </section>
        )}

        <section style={{ marginTop: 32, padding: 22, borderRadius: 14, background: '#ffffff', border: '1px solid #e7e5e4' }}>
          <p style={{ margin: 0, color: '#334155', lineHeight: 1.6 }}>
            Apply through GenuAI by submitting evidence for each requirement. Hiring decisions are made by people. AI output supports review and does not decide on its own.
          </p>
          <Link
            href="/login?mode=register&role=candidate"
            style={{ display: 'inline-block', marginTop: 14, padding: '12px 24px', borderRadius: 10, background: '#946a0a', color: '#fff', fontWeight: 800, textDecoration: 'none' }}
          >
            Create a candidate account
          </Link>
        </section>
      </div>
    </main>
  );
}
