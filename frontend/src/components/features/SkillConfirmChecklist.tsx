'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';
import toast from 'react-hot-toast';

type Props = { resumeId: string };

type SkillsResponse = {
  suggested: string[];
  confirmed: string[];
  isConfirmed: boolean;
};

export default function SkillConfirmChecklist({ resumeId }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [suggested, setSuggested] = useState<string[]>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [savedCount, setSavedCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .get<SkillsResponse>(`/candidate/resumes/${resumeId}/skills`)
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        setSuggested(data.suggested || []);
        // Pre-check: previously confirmed skills, or everything if never confirmed
        const initial = data.isConfirmed ? data.confirmed : data.suggested;
        setChecked(new Set(initial || []));
        setSavedCount(data.isConfirmed ? (data.confirmed || []).length : null);
      })
      .catch((e) => {
        if (!cancelled) setError(e?.response?.data?.error || 'Could not load skills.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [resumeId]);

  function toggle(skill: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(skill)) {
        next.delete(skill);
      } else {
        next.add(skill);
      }
      return next;
    });
  }

  async function confirm() {
    setSubmitting(true);
    try {
      const confirmed = Array.from(checked);
      const res = await api.post<{ confirmed: string[] }>(
        `/candidate/resumes/${resumeId}/skills/confirm`,
        { confirmed }
      );
      setSavedCount(res.data.confirmed.length);
      toast.success(`Saved. ${res.data.confirmed.length} skills confirmed.`);
      window.dispatchEvent(new Event('genuai:profile-changed'));
    } catch (e: any) {
      toast.error(e?.response?.data?.error || 'Could not save skills.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <p style={{ color: 'var(--text-muted)' }}>Loading skills…</p>;
  if (error) return <p style={{ color: 'var(--danger, #dc2626)' }}>{error}</p>;

  if (suggested.length === 0) {
    return (
      <p style={{ color: 'var(--text-secondary)' }}>
        No skills found in your resume. Upload a clearer file or add skills manually.
      </p>
    );
  }

  return (
    <div className="card" style={{ marginTop: 12, padding: 16 }}>
      <h4 style={{ color: 'var(--text-primary)', marginBottom: 8 }}>Confirm your skills</h4>
      <p style={{ color: 'var(--text-secondary)', fontSize: 13, marginBottom: 12 }}>
        Only the skills you confirm will be used for vacancy matching.
      </p>
      <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '8px 16px' }}>
        {suggested.map((skill) => (
          <li key={skill}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={checked.has(skill)}
                onChange={() => toggle(skill)}
              />
              <span style={{ color: 'var(--text-primary)' }}>{skill}</span>
            </label>
          </li>
        ))}
      </ul>
      <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={confirm}
          disabled={submitting}
        >
          {submitting ? 'Saving…' : 'Confirm skills'}
        </button>
        {savedCount !== null && (
          <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
            {savedCount} confirmed
          </span>
        )}
      </div>
    </div>
  );
}
