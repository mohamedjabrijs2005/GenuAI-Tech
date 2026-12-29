'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';

interface Row {
  requirementId: string;
  name: string;
  candidatesMissing: number;
  candidatesTotal: number;
  missingPct: number;
  suggestion: string | null;
}

export default function RequirementCalibrator({ vacancyId }: { vacancyId: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [poolSize, setPoolSize] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api.get(`/company/vacancies/${vacancyId}/calibration`)
      .then(res => {
        if (!active) return;
        setRows(res.data.requirements || []);
        setPoolSize(res.data.poolSize || 0);
      })
      .catch(() => active && setRows([]))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [vacancyId]);

  if (loading) return null;

  return (
    <section className="card" style={{ padding: 20, marginTop: 24 }}>
      <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 4px' }}>Requirement calibration</h2>
      <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 14px' }}>
        Which required skills block the interested pool ({poolSize} candidates). Decisions stay with you.
      </p>
      {rows.length === 0 ? (
        <p style={{ fontSize: 13, color: '#64748b' }}>No required skills to calibrate yet.</p>
      ) : (
        <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'left', color: '#64748b' }}>
              <th style={{ padding: '6px 0' }}>Required skill</th>
              <th>Missing</th>
              <th>Share</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.requirementId} style={{ borderTop: '1px solid #e2e8f0' }}>
                <td style={{ padding: '8px 0' }}>
                  {r.name}
                  {r.suggestion && (
                    <div style={{ fontSize: 11, color: '#b45309', marginTop: 2 }}>{r.suggestion}</div>
                  )}
                </td>
                <td>{r.candidatesMissing} of {r.candidatesTotal}</td>
                <td style={{ fontWeight: 700, color: r.missingPct >= 50 ? '#b45309' : '#0f766e' }}>{r.missingPct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
