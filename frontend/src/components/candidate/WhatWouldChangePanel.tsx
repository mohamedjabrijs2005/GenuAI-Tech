'use client';

import React, { useEffect, useState } from 'react';
import { TrendingUp } from 'lucide-react';
import api from '@/lib/api';

type Role = { title: string; currentPct: number; suggestions: { skill: string; newPct: number; gainPct: number; message: string }[] };

export default function WhatWouldChangePanel() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .get('/candidate-portal/what-would-change')
        .then((res) => !cancelled && setRoles(Array.isArray(res.data?.roles) ? res.data.roles : []))
        .catch(() => !cancelled && setFailed(true));
    load();
    window.addEventListener('genuai:profile-changed', load);
    return () => {
      cancelled = true;
      window.removeEventListener('genuai:profile-changed', load);
    };
  }, []);

  if (failed || roles.length === 0) return null;

  return (
    <div className="card" style={{ padding: '20px 24px' }}>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 800, margin: '0 0 12px', color: 'var(--text-primary)' }}>
        <TrendingUp size={17} style={{ color: '#7c3aed' }} /> What would change this
      </h2>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {roles.map((r) => {
          const best = r.suggestions[0];
          return (
            <li key={r.title} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 12px' }}>
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>{r.title}</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                {best ? best.message : `You are at ${r.currentPct}%.`}
              </div>
              {r.suggestions.length > 1 && (
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  {r.suggestions.length} skills would raise this role.
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
