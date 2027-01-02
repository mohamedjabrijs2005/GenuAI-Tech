import type { Metadata } from 'next';
import Link from 'next/link';
import { fetchPublicVacancies } from './lib';
import LiveVacancyList from './LiveVacancyList';

export const metadata: Metadata = {
  title: 'Open Vacancies',
  description: 'Browse published job vacancies from verified companies, with the requirements each role asks for.',
  alternates: { canonical: '/vacancies' },
};

export default async function VacanciesPage() {
  const initial = await fetchPublicVacancies();

  return (
    <main style={{ minHeight: '100vh', background: '#fafaf9', padding: '48px 20px', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <Link href="/" style={{ fontSize: 14, color: '#64748b', textDecoration: 'none' }}>GenuAI Technologies</Link>
        <h1 style={{ fontSize: 34, fontWeight: 800, color: '#0f172a', margin: '16px 0 8px' }}>Open vacancies</h1>
        <p style={{ fontSize: 16, color: '#475569', lineHeight: 1.6, marginBottom: 24 }}>
          Published roles from verified companies, with the requirements each one asks for. Candidates sign up to submit evidence against them.
        </p>
        <LiveVacancyList initial={initial} />
      </div>
    </main>
  );
}
