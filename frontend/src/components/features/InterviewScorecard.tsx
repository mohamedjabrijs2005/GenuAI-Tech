'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

interface Criterion {
  key: string;
  label: string;
  weight: number;
  anchors: Record<string, string>;
}

interface SavedScorecard {
  scores: Record<string, number>;
  overall: number;
  recommendation: string;
  notes: string | null;
  submitted_at: string;
}

const REC_LABEL: Record<string, string> = {
  STRONG_YES: 'Strong yes',
  YES: 'Yes',
  NO: 'No',
  STRONG_NO: 'Strong no',
};

export default function InterviewScorecard({ interviewId }: { interviewId: string }) {
  const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [recommendations, setRecommendations] = useState<string[]>([]);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [recommendation, setRecommendation] = useState('');
  const [notes, setNotes] = useState('');
  const [overall, setOverall] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api.get(`/interviews/${interviewId}/scorecard`)
      .then(res => {
        if (!active) return;
        const data = res.data;
        setCriteria(data.criteria || []);
        setRecommendations(data.recommendations || []);
        const saved: SavedScorecard | null = data.scorecard;
        if (saved) {
          setScores(saved.scores || {});
          setRecommendation(saved.recommendation || '');
          setNotes(saved.notes || '');
          setOverall(saved.overall);
        }
      })
      .catch(() => toast.error('Could not load the scorecard'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [interviewId]);

  const complete = criteria.length > 0 && criteria.every(c => scores[c.key]) && Boolean(recommendation);

  async function save() {
    if (!complete) return;
    setSaving(true);
    try {
      const res = await api.post(`/interviews/${interviewId}/scorecard`, { scores, recommendation, notes });
      setOverall(res.data.overall);
      toast.success('Scorecard saved');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not save the scorecard');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>Loading scorecard…</p>;

  return (
    <div style={{ marginTop: 12, padding: 16, border: '1px solid #e2e8f0', borderRadius: 10, background: '#fff' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <strong style={{ fontSize: 13 }}>Interview scorecard</strong>
        {overall !== null && (
          <span style={{ fontSize: 12, fontWeight: 700, color: '#0f766e' }}>Overall {overall} / 100</span>
        )}
      </div>

      {criteria.map(c => (
        <div key={c.key} style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
            <span style={{ fontWeight: 600 }}>{c.label} <span style={{ color: '#64748b' }}>({c.weight}%)</span></span>
            <span style={{ color: '#64748b' }}>{scores[c.key] ? `${scores[c.key]} / 5` : 'Not scored'}</span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {[1, 2, 3, 4, 5].map(n => (
              <button
                key={n}
                type="button"
                onClick={() => setScores(s => ({ ...s, [c.key]: n }))}
                aria-pressed={scores[c.key] === n}
                style={{
                  flex: 1, padding: '6px 0', borderRadius: 6, fontSize: 12, cursor: 'pointer',
                  border: `1px solid ${scores[c.key] === n ? '#0f766e' : '#cbd5e1'}`,
                  background: scores[c.key] === n ? '#0f766e' : '#fff',
                  color: scores[c.key] === n ? '#fff' : '#334155',
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
            1: {c.anchors['1']} · 3: {c.anchors['3']} · 5: {c.anchors['5']}
          </div>
        </div>
      ))}

      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Recommendation</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {recommendations.map(r => (
            <button
              key={r}
              type="button"
              onClick={() => setRecommendation(r)}
              aria-pressed={recommendation === r}
              style={{
                padding: '6px 12px', borderRadius: 6, fontSize: 12, cursor: 'pointer',
                border: `1px solid ${recommendation === r ? '#0f766e' : '#cbd5e1'}`,
                background: recommendation === r ? '#ecfdf5' : '#fff',
                color: '#0f172a', fontWeight: recommendation === r ? 700 : 400,
              }}
            >
              {REC_LABEL[r] || r}
            </button>
          ))}
        </div>
      </div>

      <textarea
        value={notes}
        onChange={e => setNotes(e.target.value)}
        placeholder="Notes for the hiring panel (visible to recruiters only)"
        rows={3}
        style={{ width: '100%', fontSize: 12, padding: 8, borderRadius: 6, border: '1px solid #cbd5e1', boxSizing: 'border-box' }}
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
        <span style={{ fontSize: 11, color: '#64748b' }}>
          {complete ? 'Ready to save' : 'Score every criterion and choose a recommendation to save'}
        </span>
        <button
          type="button"
          onClick={save}
          disabled={!complete || saving}
          style={{
            padding: '8px 16px', borderRadius: 8, fontSize: 12, fontWeight: 600, border: 'none',
            background: complete ? '#0f766e' : '#cbd5e1', color: '#fff', cursor: complete ? 'pointer' : 'not-allowed',
          }}
        >
          {saving ? 'Saving…' : 'Save scorecard'}
        </button>
      </div>
    </div>
  );
}
