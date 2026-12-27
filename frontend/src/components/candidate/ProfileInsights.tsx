'use client';

import React from 'react';
import { CheckCircle2, Circle, Sparkles } from 'lucide-react';

type CompletionItem = { key: string; label: string; completed: boolean };

export default function ProfileInsights({
  items,
  skillCount,
}: {
  items: CompletionItem[] | null | undefined;
  skillCount: number;
}) {
  const missing = (items || []).filter((i) => !i.completed);
  const card: React.CSSProperties = {
    background: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: 12,
    padding: '16px 18px',
  };
  const heading: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 13.5,
    fontWeight: 800,
    color: 'var(--text-primary)',
    margin: '0 0 10px',
  };

  return (
    <>
      <div style={card}>
        <h3 style={heading}>
          <Sparkles size={15} style={{ color: '#b45309' }} /> Next steps
        </h3>
        {missing.length === 0 ? (
          <div style={{ fontSize: 12.5, color: '#065f46', display: 'flex', gap: 6, alignItems: 'center' }}>
            <CheckCircle2 size={14} /> Your core profile is complete.
          </div>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {missing.slice(0, 4).map((item) => (
              <li key={item.key} style={{ display: 'flex', gap: 8, fontSize: 12.5, color: '#475569' }}>
                <Circle size={13} style={{ marginTop: 2, flexShrink: 0 }} />
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div style={card}>
        <h3 style={heading}>
          <CheckCircle2 size={15} style={{ color: '#0f766e' }} /> Your skills
        </h3>
        <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1 }}>{skillCount}</div>
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
          {skillCount === 0
            ? 'Upload your resume and confirm the skills you have. Only confirmed skills are used for role matches.'
            : 'Confirmed skills are used to match you with roles. Add or confirm more to widen your matches.'}
        </div>
      </div>
    </>
  );
}
