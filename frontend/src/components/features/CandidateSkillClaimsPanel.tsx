'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { CheckCircle2, Plus, Trash2, ShieldCheck, AlertCircle, FileCheck } from 'lucide-react';
import api from '@/lib/api';
import toast from 'react-hot-toast';
import { SkillProofBadge, SkillProofItem } from './SkillProofBadge';
import { findSkillProofForRequirement } from '@/lib/skillProof';

interface SkillClaim {
  id: string;
  skill_name: string;
  claim_text?: string;
  source: string;
  confirmed_by_candidate: boolean;
}

interface RequirementItem {
  id: string;
  name: string;
  importance?: string;
}

export function CandidateSkillClaimsPanel({
  targetId,
  suggestedSkills = [],
  requirements = [],
}: {
  targetId: string;
  suggestedSkills?: string[];
  requirements?: RequirementItem[];
}) {
  const [claims, setClaims] = useState<SkillClaim[]>([]);
  const [proofSkills, setProofSkills] = useState<SkillProofItem[]>([]);
  const [evidenceList, setEvidenceList] = useState<any[]>([]);
  const [skillInput, setSkillInput] = useState('');
  const [claimNote, setClaimNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [claimsRes, proofRes, evRes] = await Promise.all([
        api.get('/candidate/skill-claims').catch(() => ({ data: { claims: [] } })),
        api.get(`/candidate/skill-claims/targets/${targetId}/proof`).catch(() => ({ data: { skills: [] } })),
        api.get(`/candidate-portal/targets/${targetId}/evidence`).catch(() => ({ data: { evidence: [] } })),
      ]);
      setClaims(claimsRes.data?.claims || []);
      setProofSkills(proofRes.data?.skills || []);
      setEvidenceList(evRes.data?.evidence || []);
    } catch (_) {
      // Quietly fallback
    } finally {
      setLoading(false);
    }
  }, [targetId]);

  useEffect(() => {
    if (targetId) loadAll();
  }, [targetId, loadAll]);

  const handleQuickConfirm = async (skillName: string) => {
    setBusy(true);
    try {
      const existing = claims.find(
        (c) => String(c.skill_name || '').trim().toLowerCase() === skillName.trim().toLowerCase()
      );
      let claimId = existing?.id;
      if (!claimId) {
        const res = await api.post('/candidate/skill-claims', {
          claims: [{ skillName, source: 'manual' }],
        });
        claimId = res.data?.claims?.[0]?.id;
      }
      if (claimId) {
        await api.patch(`/candidate/skill-claims/${claimId}/confirm`);
      }
      toast.success(`Confirmed skill claim for "${skillName}"`);
      await loadAll();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to confirm skill claim');
    } finally {
      setBusy(false);
    }
  };

  const handleAddClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!skillInput.trim()) return;
    setBusy(true);
    try {
      const res = await api.post('/candidate/skill-claims', {
        claims: [{ skillName: skillInput.trim(), claimText: claimNote.trim() || null, source: 'manual' }],
      });
      const claimId = res.data?.claims?.[0]?.id;
      if (claimId) {
        await api.patch(`/candidate/skill-claims/${claimId}/confirm`);
      }
      setSkillInput('');
      setClaimNote('');
      toast.success('Skill claim confirmed and proof level updated.');
      await loadAll();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to add skill claim');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async (claimId: string) => {
    setBusy(true);
    try {
      await api.patch(`/candidate/skill-claims/${claimId}/confirm`);
      toast.success('Skill claim confirmed and proof level recalculated');
      await loadAll();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to confirm claim');
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async (claimId: string) => {
    setBusy(true);
    try {
      await api.delete(`/candidate/skill-claims/${claimId}`);
      toast.success('Skill claim withdrawn');
      await loadAll();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to withdraw claim');
    } finally {
      setBusy(false);
    }
  };

  const displayReqs: RequirementItem[] = requirements.length > 0
    ? requirements
    : proofSkills.map((p) => ({
        id: String(p.requirementId || p.requirement_id || p.skillName),
        name: String(p.skillName || p.skill_name || ''),
        importance: p.importance,
      }));

  return (
    <div className="card" style={{ padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <ShieldCheck size={18} style={{ color: '#0f766e' }} />
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: 'var(--text-primary)' }}>
            Skill Claims &amp; Live Proof Status
          </h2>
        </div>
        <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
          Confirm each skill you have and submit supporting evidence to upgrade your proof status from Claimed to Verified.
        </p>
      </div>

      {/* Requirement-by-Requirement Proof & One-Click Confirm */}
      {displayReqs.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {displayReqs.map((req) => {
            const proof = findSkillProofForRequirement(proofSkills, req);
            const reqEv = evidenceList.filter((e) => e.requirement_id === req.id);
            const acceptedEv = reqEv.some((e) => e.review_status === 'ACCEPTED');
            const pendingEv = reqEv.some((e) => ['SUBMITTED', 'PENDING_REVIEW', 'UNDER_REVIEW'].includes(e.review_status));
            const claimedMatch = claims.find(
              (c) => String(c.skill_name || '').trim().toLowerCase() === req.name.trim().toLowerCase() && c.confirmed_by_candidate
            );
            const level = String(proof?.proofLevel || proof?.proof_level || (acceptedEv ? 'verified' : claimedMatch ? 'claimed' : 'not_assessed')).toLowerCase();
            const isVerified = level === 'verified' || acceptedEv;

            return (
              <div
                key={req.id}
                style={{
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: `1px solid ${isVerified ? '#99f6e4' : 'var(--border)'}`,
                  background: isVerified ? '#f0fdfa' : '#f8fafc',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-primary)' }}>{req.name}</span>
                    {req.importance && (
                      <span style={{ fontSize: 10.5, fontWeight: 700, padding: '1px 6px', borderRadius: 4, background: String(req.importance).toUpperCase().includes('PREF') ? '#fef3c7' : '#fee2e2', color: String(req.importance).toUpperCase().includes('PREF') ? '#92400e' : '#991b1b' }}>
                        {req.importance}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 3, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>
                      Evidence: {acceptedEv ? 'Accepted (Verified)' : pendingEv ? 'Submitted (Pending Review)' : reqEv.length > 0 ? `${reqEv.length} item(s)` : 'None submitted'}
                    </span>
                    {proof?.reason && <span>· {proof.reason}</span>}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <SkillProofBadge item={proof || { skillName: req.name, proofLevel: level, status: level === 'claimed' ? 'partial' : 'missing' }} />
                  {!claimedMatch && !isVerified && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleQuickConfirm(req.name)}
                      className="btn btn-gold btn-xs"
                      style={{ minHeight: 34, padding: '4px 10px', fontSize: 11.5 }}
                    >
                      Confirm Skill
                    </button>
                  )}
                  {!isVerified && (
                    <Link
                      href={`/candidate/targets/${targetId}/evidence`}
                      className="btn btn-secondary btn-xs"
                      style={{ minHeight: 34, padding: '4px 10px', fontSize: 11.5, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      <FileCheck size={12} /> {reqEv.length > 0 ? 'View Evidence' : 'Submit Evidence'}
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Optional custom skill claim */}
      <form onSubmit={handleAddClaim} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="text"
          list={`skill-suggestions-${targetId}`}
          value={skillInput}
          onChange={(e) => setSkillInput(e.target.value)}
          placeholder="Add another skill claim (optional)..."
          className="form-input"
          style={{ flex: 1, minWidth: 200, minHeight: 40 }}
        />
        <datalist id={`skill-suggestions-${targetId}`}>
          {suggestedSkills.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <input
          type="text"
          value={claimNote}
          onChange={(e) => setClaimNote(e.target.value)}
          placeholder="Brief experience context (optional)..."
          className="form-input"
          style={{ flex: 1, minWidth: 180, minHeight: 40 }}
        />
        <button type="submit" disabled={busy || !skillInput.trim()} className="btn btn-secondary btn-sm" style={{ minHeight: 40, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Plus size={14} /> Add &amp; Confirm Claim
        </button>
      </form>

      {/* Active Confirmed Claims Chips */}
      {!loading && claims.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {claims.map((c) => (
            <div
              key={c.id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 10px',
                borderRadius: 8,
                border: `1px solid ${c.confirmed_by_candidate ? '#99f6e4' : '#fde68a'}`,
                background: c.confirmed_by_candidate ? '#f0fdfa' : '#fffbeb',
                fontSize: 12.5,
              }}
            >
              <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{c.skill_name}</span>
              {!c.confirmed_by_candidate ? (
                <button
                  type="button"
                  onClick={() => handleConfirm(c.id)}
                  disabled={busy}
                  style={{ padding: '2px 8px', borderRadius: 5, background: '#854d0e', color: '#ffffff', border: 'none', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                >
                  Confirm
                </button>
              ) : (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11, fontWeight: 700, color: '#0f766e' }}>
                  <CheckCircle2 size={12} /> Confirmed
                </span>
              )}
              <button
                type="button"
                onClick={() => handleWithdraw(c.id)}
                disabled={busy}
                title="Withdraw claim"
                style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: 2 }}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {!loading && displayReqs.length === 0 && claims.length === 0 && (
        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <AlertCircle size={14} /> Add your first skill claim above to compute your vacancy proof matrix.
        </div>
      )}
    </div>
  );
}
