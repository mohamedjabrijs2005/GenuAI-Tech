'use client';

import { useEffect, useState } from 'react';
import { Clock, CheckCircle2, HelpCircle, AlertTriangle, Scale, Loader2 } from 'lucide-react';
import api from '@/lib/api';

interface PrepItem {
  requirementId: string;
  name: string;
  category: string;
  reqType: string;
  priority: string;
  evidenceTitle?: string | null;
  prompt: string;
}

interface PrepPacket {
  vacancyTitle: string;
  candidateDisplayName: string;
  identityRevealed: boolean;
  durationMins: number;
  separationNotice: string;
  assessmentSnapshot: { overallScore: number; label: string } | null;
  verifiedStrengths: PrepItem[];
  claimsToProbe: PrepItem[];
  skillGaps: PrepItem[];
  verificationPrompts: { code: string; skill: string; note: string }[];
  timebox: { segment: string; minutes: number }[];
  calibration: {
    submittedCount: number;
    averageScore: number | null;
    spread: number | null;
    needsCalibration: boolean;
    summary: string;
  };
}

export default function InterviewPrepPacket({ interviewId }: { interviewId: string }) {
  const [packet, setPacket] = useState<PrepPacket | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api.get(`/interviews/${interviewId}/prep-packet`)
      .then((res) => { if (active) setPacket(res.data); })
      .catch((err) => { if (active) setError(err?.response?.data?.error || 'Could not load interview brief.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [interviewId]);

  if (loading) {
    return (
      <div style={{ marginTop: 10, padding: 14, borderRadius: 10, border: '1px solid #e9e0c9', background: '#fffdf7', fontSize: 12, color: '#78716c', display: 'flex', alignItems: 'center', gap: 6 }}>
        <Loader2 size={14} className="animate-spin" /> Building evidence-driven interview brief…
      </div>
    );
  }

  if (error || !packet) {
    return (
      <div style={{ marginTop: 10, padding: 12, borderRadius: 10, border: '1px solid #fecaca', background: '#fef2f2', fontSize: 12, color: '#991b1b' }}>
        {error || 'Brief unavailable.'}
      </div>
    );
  }

  return (
    <div style={{ marginTop: 12, padding: 16, borderRadius: 12, border: '1px solid #e9e0c9', background: '#ffffff', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#854d0e' }}>
            Structured Interview Brief
          </div>
          <div style={{ fontSize: 14, fontWeight: 800, color: '#1c1917' }}>
            {packet.candidateDisplayName} · {packet.vacancyTitle}
          </div>
        </div>
        {packet.assessmentSnapshot && (
          <div style={{ padding: '6px 10px', borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', textAlign: 'right' }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase' }}>Official Assessment</div>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#1c1917' }}>{packet.assessmentSnapshot.overallScore}%</div>
          </div>
        )}
      </div>

      <div style={{ fontSize: 11.5, color: '#78716c', padding: '7px 10px', borderRadius: 8, background: '#fffdf7', border: '1px solid #e9e0c9' }}>
        {packet.separationNotice}
      </div>

      {/* Scorecard Calibration */}
      <div style={{
        padding: '10px 12px',
        borderRadius: 8,
        background: packet.calibration.needsCalibration ? '#fef3c7' : '#fffdf5',
        border: `1px solid ${packet.calibration.needsCalibration ? '#d4af37' : '#fde68a'}`,
        fontSize: 12,
        color: '#44403c',
        display: 'flex',
        gap: 8,
        alignItems: 'flex-start',
      }}>
        <Scale size={15} style={{ color: '#854d0e', flexShrink: 0, marginTop: 1 }} />
        <div>
          <strong style={{ color: '#1c1917' }}>
            Calibration ({packet.calibration.submittedCount} scorecard{packet.calibration.submittedCount === 1 ? '' : 's'})
            {packet.calibration.averageScore !== null ? ` · Avg ${packet.calibration.averageScore}` : ''}
          </strong>
          <div style={{ marginTop: 2 }}>{packet.calibration.summary}</div>
        </div>
      </div>

      {/* Timebox */}
      <div>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: '#44403c', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
          <Clock size={13} style={{ color: '#b8860b' }} /> Suggested {packet.durationMins}-Minute Plan
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {packet.timebox.map((t) => (
            <div key={t.segment} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #e9e0c9', background: '#fffdf7', fontSize: 11.5, color: '#44403c' }}>
              <strong style={{ color: '#854d0e' }}>{t.minutes}m</strong> {t.segment}
            </div>
          ))}
        </div>
      </div>

      {/* Three evidence buckets */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
        <div style={{ padding: 10, borderRadius: 8, border: '1px solid #fde68a', background: '#fffbeb' }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, color: '#854d0e', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
            <CheckCircle2 size={13} /> Verified Strengths ({packet.verifiedStrengths.length})
          </div>
          {packet.verifiedStrengths.length === 0 ? (
            <div style={{ fontSize: 11.5, color: '#78716c' }}>None verified yet.</div>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 16, fontSize: 11.5, color: '#44403c', display: 'flex', flexDirection: 'column', gap: 5 }}>
              {packet.verifiedStrengths.slice(0, 5).map((item) => (
                <li key={item.requirementId}><strong>{item.name}:</strong> {item.prompt}</li>
              ))}
            </ul>
          )}
        </div>

        <div style={{ padding: 10, borderRadius: 8, border: '1px solid #e9e0c9', background: '#fffdf7' }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, color: '#a16207', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
            <HelpCircle size={13} /> Unverified Claims ({packet.claimsToProbe.length})
          </div>
          {packet.claimsToProbe.length === 0 ? (
            <div style={{ fontSize: 11.5, color: '#78716c' }}>No unverified claims queued.</div>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 16, fontSize: 11.5, color: '#44403c', display: 'flex', flexDirection: 'column', gap: 5 }}>
              {packet.claimsToProbe.slice(0, 5).map((item) => (
                <li key={item.requirementId}><strong>{item.name}:</strong> {item.prompt}</li>
              ))}
            </ul>
          )}
        </div>

        <div style={{ padding: 10, borderRadius: 8, border: '1px solid #e9e0c9', background: '#ffffff' }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, color: '#44403c', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
            <AlertTriangle size={13} style={{ color: '#b8860b' }} /> Skill Gaps ({packet.skillGaps.length})
          </div>
          {packet.skillGaps.length === 0 ? (
            <div style={{ fontSize: 11.5, color: '#78716c' }}>No uncovered requirements.</div>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 16, fontSize: 11.5, color: '#44403c', display: 'flex', flexDirection: 'column', gap: 5 }}>
              {packet.skillGaps.slice(0, 5).map((item) => (
                <li key={item.requirementId}><strong>{item.name}:</strong> {item.prompt}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {packet.verificationPrompts.length > 0 && (
        <div style={{ fontSize: 11.5, color: '#854d0e', padding: '8px 10px', borderRadius: 8, background: '#fef9c3', border: '1px solid #fde68a' }}>
          <strong>Ownership reminder:</strong>{' '}
          {packet.verificationPrompts.map((v) => v.skill).join(', ')} currently rely on self-claims or resume mentions — verify hands-on authorship live.
        </div>
      )}
    </div>
  );
}
