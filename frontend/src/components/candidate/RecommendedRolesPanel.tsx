'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Sparkles, ChevronRight } from 'lucide-react';
import api from '@/lib/api';

type MatchedSkill = { skillKey: string; level: 'verified' | 'assessed' | 'claimed' };
type MissingSkill = { skillKey: string };
type RecommendedRole = {
  roleId: string;
  title: string;
  companyName: string | null;
  coverage: number;
  score: number;
  matchedCount: number;
  requiredCount: number;
  matchedSkills: MatchedSkill[];
  missingSkills: MissingSkill[];
};

function prettySkill(key: string): string {
  return key.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function RecommendedRolesPanel() {
  const [roles, setRoles] = useState<RecommendedRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = React.useCallback(() => {
    api
      .get('/candidate-portal/recommended-roles')
      .then((res) => {
        setRoles(Array.isArray(res.data?.roles) ? res.data.roles : []);
        setFailed(false);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    // Refresh whenever resume or skills change in this tab, so matches appear without a reload.
    window.addEventListener('genuai:profile-changed', load);
    return () => window.removeEventListener('genuai:profile-changed', load);
  }, [load]);

  // Non-critical panel: if it cannot load, show nothing rather than an error.
  if (failed) return null;

  return (
    <div className="card" style={{ padding: '20px 24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <Sparkles size={18} style={{ color: 'var(--primary, #4f46e5)' }} />
        <h2 style={{ fontSize: 15, fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
          Recommended roles for you
        </h2>
      </div>

      {loading ? (
        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Finding roles that fit your skills...</div>
      ) : roles.length === 0 ? (
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>
            No matching roles yet
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            Confirm your skills from your resume to see roles that match them.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {roles.map((role) => (
            <div
              key={role.roleId}
              style={{ border: '1px solid var(--border, #e2e8f0)', borderRadius: 10, padding: '12px 14px' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>{role.title}</div>
                  {role.companyName && (
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{role.companyName}</div>
                  )}
                </div>
                <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--primary, #4f46e5)', whiteSpace: 'nowrap' }}>
                  {role.coverage}%
                </div>
              </div>

              <div style={{ height: 6, background: '#e2e8f0', borderRadius: 4, margin: '8px 0', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${role.coverage}%`,
                    height: '100%',
                    background: 'var(--primary, #4f46e5)',
                    borderRadius: 4,
                  }}
                />
              </div>

              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                You match {role.matchedCount} of {role.requiredCount} required skills.
              </div>

              {role.missingSkills.length > 0 && (
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                  To improve: {role.missingSkills.slice(0, 4).map((m) => prettySkill(m.skillKey)).join(', ')}
                </div>
              )}
            </div>
          ))}

          <Link
            href="/candidate/vacancies"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12.5, fontWeight: 600, color: 'var(--primary, #4f46e5)', textDecoration: 'none' }}
          >
            See matching vacancies <ChevronRight size={14} />
          </Link>
        </div>
      )}
    </div>
  );
}
