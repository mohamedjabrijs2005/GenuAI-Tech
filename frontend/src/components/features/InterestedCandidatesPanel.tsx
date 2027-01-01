'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Sparkles, RefreshCw, MapPin, Mail, EyeOff } from 'lucide-react';
import api from '@/lib/api';

interface InterestedCandidate {
  id: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  location?: string;
  candidate_label?: string;
  identity_revealed?: boolean;
  interest_id: string;
  interested_at: string;
  target_id?: string | null;
  target_status?: string | null;
}

export function InterestedCandidatesPanel({ vacancyId }: { vacancyId: string }) {
  const [candidates, setCandidates] = useState<InterestedCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadInterested = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/company/vacancies/${vacancyId}/interested-candidates`);
      setCandidates(res.data?.candidates || []);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Could not load interested candidates.');
    } finally {
      setLoading(false);
    }
  }, [vacancyId]);

  useEffect(() => {
    if (vacancyId) loadInterested();
  }, [vacancyId, loadInterested]);

  return (
    <div style={{ background: '#ffffff', border: '1px solid #e9e0c9', borderRadius: 14, padding: '20px 24px', boxShadow: '0 1px 3px rgba(184, 134, 11, 0.06)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sparkles size={18} style={{ color: '#b8860b' }} />
          <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 800, color: '#0f172a' }}>
            Interested Candidates ({candidates.length})
          </h2>
        </div>
        <button type="button" onClick={loadInterested} disabled={loading} className="btn btn-secondary btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {loading ? (
        <div style={{ fontSize: 13, color: '#64748b', padding: 12 }}>Loading interested candidates…</div>
      ) : error ? (
        <div style={{ fontSize: 13, color: '#b91c1c', padding: 12, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8 }}>{error}</div>
      ) : candidates.length === 0 ? (
        <div style={{ fontSize: 13, color: '#64748b', padding: 16, background: '#fffdf7', border: '1px solid #e9e0c9', borderRadius: 8 }}>
          No candidates have expressed interest in this vacancy yet.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 }}>
          {candidates.map((c) => {
            const revealed = c.identity_revealed === true;
            const fullName = `${c.first_name || ''} ${c.last_name || ''}`.trim();
            const heading = revealed && fullName ? fullName : (c.candidate_label || 'Candidate');
            return (
              <div key={c.interest_id} style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid #e9e0c9', background: '#fffdf7' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13.5, color: '#0f172a', marginBottom: 4 }}>
                  {!revealed && <EyeOff size={12} style={{ color: '#b8860b', flexShrink: 0 }} />}
                  <span>{heading}</span>
                </div>
                {revealed && c.email ? (
                  <div style={{ fontSize: 12, color: '#64748b', display: 'flex', alignItems: 'center', gap: 4, marginBottom: 2 }}>
                    <Mail size={11} /> {c.email}
                  </div>
                ) : !revealed ? (
                  <div style={{ fontSize: 11.5, color: '#92400e', marginBottom: 2 }}>
                    Identity hidden until shortlisted
                  </div>
                ) : null}
                {revealed && c.location && (
                  <div style={{ fontSize: 12, color: '#64748b', display: 'flex', alignItems: 'center', gap: 4, marginBottom: 6 }}>
                    <MapPin size={11} /> {c.location}
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#64748b', marginTop: 6 }}>
                  <span>{c.target_id ? `Target: ${(c.target_status || 'ACTIVE').replace(/_/g, ' ')}` : 'Interest Expressed'}</span>
                  <span>{new Date(c.interested_at).toLocaleDateString()}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
