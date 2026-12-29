'use client';

import { useState } from 'react';

export const REJECTION_OPTIONS: { code: string; label: string }[] = [
  { code: 'MISSING_REQUIRED_EVIDENCE', label: 'No verified or assessed evidence for a required skill' },
  { code: 'BELOW_COVERAGE_THRESHOLD', label: "Coverage of required skills is below this role's threshold" },
  { code: 'ASSESSMENT_NOT_PASSED', label: 'Role assessment not passed' },
  { code: 'EVIDENCE_NOT_SUBMITTED', label: 'Evidence for required skills not submitted' },
];

export default function RejectReasonDialog({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: (reasons: string[]) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);

  const toggle = (code: string) =>
    setPicked(p => (p.includes(code) ? p.filter(c => c !== code) : p.length < 4 ? [...p, code] : p));

  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 16 }}>
      <div className="card" style={{ width: '100%', maxWidth: 480, padding: 24 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 4px' }}>Reject candidate</h2>
        <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 16px' }}>
          Choose up to four reasons. The candidate will see these, tied to their evidence. Personal characteristics are never used.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {REJECTION_OPTIONS.map(o => (
            <label key={o.code} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
              <input type="checkbox" checked={picked.includes(o.code)} onChange={() => toggle(o.code)} style={{ marginTop: 3 }} />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={picked.length === 0} onClick={() => onConfirm(picked)}>
            Reject with reasons
          </button>
        </div>
      </div>
    </div>
  );
}
