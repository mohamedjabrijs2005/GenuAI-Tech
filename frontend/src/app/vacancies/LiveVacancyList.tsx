'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getApiBaseUrl } from '@/lib/env';
import { formatLabel, type PublicVacancy } from './lib';

const REFRESH_MS = 30_000;

export default function LiveVacancyList({ initial }: { initial: PublicVacancy[] | null }) {
  const [vacancies, setVacancies] = useState<PublicVacancy[] | null>(initial);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function refresh() {
      try {
        const res = await fetch(`${getApiBaseUrl()}/public/vacancies`, { cache: 'no-store' });
        if (!res.ok) throw new Error('bad status');
        const json = await res.json();
        if (!cancelled && Array.isArray(json.vacancies)) {
          setVacancies(json.vacancies);
          setUpdatedAt(new Date());
          setFailed(false);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    }
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  if (vacancies === null) {
    return <p style={{ color: '#92400e' }}>Vacancies are unavailable right now. Please check back shortly.</p>;
  }

  return (
    <>
      <p style={{ fontSize: 13, color: '#64748b', marginBottom: 16 }}>
        {failed
          ? 'Could not refresh. Showing the last loaded list.'
          : updatedAt
          ? `Updated ${updatedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}. Refreshes every 30 seconds.`
          : 'Refreshes every 30 seconds.'}
      </p>

      {vacancies.length === 0 && (
        <p style={{ color: '#475569' }}>No published vacancies right now. New roles appear here automatically.</p>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {vacancies.map((v) => (
          <Link
            key={v.id}
            href={`/vacancies/${v.id}`}
            style={{ display: 'block', padding: 22, borderRadius: 14, background: '#ffffff', border: '1px solid #e7e5e4', textDecoration: 'none', color: 'inherit' }}
          >
            <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a' }}>{v.title}</div>
            <div style={{ fontSize: 14, color: '#475569', marginTop: 4 }}>
              {v.company_name}{v.department_name ? `, ${v.department_name}` : ''}
            </div>
            <div style={{ fontSize: 13, color: '#64748b', marginTop: 8, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {v.location && <span>{v.location}</span>}
              {v.work_mode && <span>{formatLabel(v.work_mode)}</span>}
              {v.employment_type && <span>{formatLabel(v.employment_type)}</span>}
              {v.salary_range && <span>{v.salary_range}</span>}
            </div>
            {v.requirements.length > 0 && (
              <div style={{ fontSize: 12, color: '#334155', marginTop: 10 }}>
                Requirements: {v.requirements.slice(0, 4).join(', ')}{v.requirements.length > 4 ? ' and more' : ''}
              </div>
            )}
          </Link>
        ))}
      </div>
    </>
  );
}
