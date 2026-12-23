'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import api from '@/lib/api';

type RankedVacancy = {
  vacancyId: string;
  title: string;
  companyName: string;
  requiredCount: number;
  claimedCount: number;
  claimedText: string;
  missing: string[];
  needsMapping?: string[];
  nonSkill?: Array<{ name: string; reason?: string | null; label?: string }>;
  unmapped?: string[];
};

type RankedResponse = {
  hasConfirmedSkills: boolean;
  vacancies: RankedVacancy[];
};

export default function VacancyRankingList() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasConfirmedSkills, setHasConfirmedSkills] = useState(true);
  const [vacancies, setVacancies] = useState<RankedVacancy[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    api
      .get<RankedResponse>('/candidate/vacancies/ranked')
      .then((res) => {
        if (cancelled) return;
        setHasConfirmedSkills(res.data?.hasConfirmedSkills !== false);
        setVacancies(Array.isArray(res.data?.vacancies) ? res.data.vacancies : []);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e?.response?.data?.error || 'Could not load skill-matched vacancies.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="card" style={{ padding: 20 }}>
        <p style={{ color: 'var(--text-muted)', margin: 0 }}>Loading skill-matched vacancies…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="card" style={{ padding: 20 }}>
        <p style={{ color: 'var(--danger, #dc2626)', margin: 0 }}>{error}</p>
      </div>
    );
  }

  if (!hasConfirmedSkills) {
    return (
      <div className="card" style={{ padding: 20 }}>
        <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
          Confirm your skills first to see matching vacancies.{' '}
          <Link href="/candidate/profile" style={{ color: 'var(--primary)', fontWeight: 700 }}>
            Go to Profile →
          </Link>
        </p>
      </div>
    );
  }

  if (vacancies.length === 0) {
    return (
      <div className="card" style={{ padding: 20 }}>
        <p style={{ color: 'var(--text-secondary)', margin: 0 }}>No open vacancies yet.</p>
      </div>
    );
  }

  return (
    <div className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <h2 style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
          Vacancies Ranked by Your Claimed Skills
        </h2>
        <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', margin: '4px 0 0' }}>
          Sorted by fewest missing mapped skills. Needs-mapping items and non-skill requirements are never shown as gaps.
        </p>
      </div>

      <div style={{ display: 'grid', gap: 10 }}>
        {vacancies.map((v) => {
          const shownMissing = v.missing.slice(0, 4);
          const extraMissing = v.missing.length - shownMissing.length;
          const needsMappingCount = Array.isArray(v.needsMapping)
            ? v.needsMapping.length
            : (Array.isArray(v.unmapped) ? v.unmapped.length : 0);
          const nonSkillCount = Array.isArray(v.nonSkill) ? v.nonSkill.length : 0;

          return (
            <div
              key={v.vacancyId}
              style={{
                padding: '14px 16px',
                borderRadius: 10,
                border: '1px solid var(--border)',
                background: '#ffffff',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                flexWrap: 'wrap',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 220, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Link
                    href={`/candidate/vacancies/${v.vacancyId}`}
                    style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--text-primary)', textDecoration: 'none' }}
                  >
                    {v.title}
                  </Link>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>· {v.companyName}</span>
                </div>

                <div style={{ fontSize: 12.5, fontWeight: 700, color: v.claimedCount > 0 ? '#065f46' : 'var(--text-secondary)' }}>
                  {v.claimedText}
                  {nonSkillCount > 0 && (
                    <span style={{ fontWeight: 500, color: 'var(--text-muted)', marginLeft: 8 }}>
                      ({nonSkillCount} not a skill requirement)
                    </span>
                  )}
                  {needsMappingCount > 0 && (
                    <span style={{ fontWeight: 500, color: '#92400e', marginLeft: 8 }}>
                      ({needsMappingCount} needs mapping — not a gap)
                    </span>
                  )}
                </div>

                {shownMissing.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>Missing:</span>
                    {shownMissing.map((skill) => (
                      <span
                        key={skill}
                        style={{
                          fontSize: 11.5,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: '#fef2f2',
                          color: '#991b1b',
                          border: '1px solid #fecaca',
                          fontWeight: 600,
                        }}
                      >
                        {skill}
                      </span>
                    ))}
                    {extraMissing > 0 && (
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>
                        +{extraMissing} more
                      </span>
                    )}
                  </div>
                )}
              </div>

              <Link href={`/candidate/vacancies/${v.vacancyId}`} className="btn btn-secondary btn-sm">
                View Role
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}
