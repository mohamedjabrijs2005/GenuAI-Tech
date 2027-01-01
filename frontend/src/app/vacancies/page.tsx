import type { Metadata } from 'next';
import Link from 'next/link';
import { fetchPublicVacancies, formatLabel } from './lib';

export const metadata: Metadata = {
  title: 'Open Vacancies | GenuAI Technologies',
  description: 'Browse verified, published job vacancies with the requirements and evidence each role asks for.',
  alternates: { canonical: '/vacancies' },
};

export default async function VacanciesPage() {
  const vacancies = await fetchPublicVacancies();

  return (
    <main style={{ minHeight: '100vh', background: '#fafaf9', padding: '48px 20px', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <Link href="/" style={{ fontSize: 13, color: '#64748b', textDecoration: 'none' }}>← GenuAI Technologies</Link>
        <h1 style={{ fontSize: 34, fontWeight: 900, color: '#0f172a', margin: '16px 0 8px' }}>Open vacancies</h1>
        <p style={{ fontSize: 15, color: '#475569', lineHeight: 1.6, marginBottom: 32 }}>
          Published roles from verified companies, with the requirements each one asks for. Candidates sign up to submit evidence against them.
        </p>

        {vacancies === null && (
          <p style={{ color: '#92400e' }}>Vacancies are temporarily unavailable. Please check back shortly.</p>
        )}

        {vacancies !== null && vacancies.length === 0 && (
          <p style={{ color: '#475569' }}>No published vacancies right now. Check back soon.</p>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {vacancies?.map((v) => (
            <Link
              key={v.id}
              href={`/vacancies/${v.id}`}
              style={{ display: 'block', padding: 22, borderRadius: 14, background: '#ffffff', border: '1px solid #e7e5e4', textDecoration: 'none', color: 'inherit' }}
            >
              <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a' }}>{v.title}</div>
              <div style={{ fontSize: 14, color: '#475569', marginTop: 4 }}>
                {v.company_name}{v.department_name ? ` · ${v.department_name}` : ''}
              </div>
              <div style={{ fontSize: 13, color: '#64748b', marginTop: 8, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                {v.location && <span>{v.location}</span>}
                {v.work_mode && <span>{formatLabel(v.work_mode)}</span>}
                {v.employment_type && <span>{formatLabel(v.employment_type)}</span>}
                {v.salary_range && <span>{v.salary_range}</span>}
              </div>
              {v.requirements.length > 0 && (
                <div style={{ fontSize: 12, color: '#334155', marginTop: 10 }}>
                  Requirements: {v.requirements.slice(0, 4).join(', ')}{v.requirements.length > 4 ? '…' : ''}
                </div>
              )}
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}
