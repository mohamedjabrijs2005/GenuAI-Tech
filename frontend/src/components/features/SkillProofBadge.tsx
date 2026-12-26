'use client';

import React from 'react';
import { ShieldCheck, CheckCircle2, Sparkles, AlertCircle, Clock, XCircle } from 'lucide-react';
import type { SkillProofItem } from '@/lib/skillProof';

export type { SkillProofItem };

export function getProofBadgeConfig(item: SkillProofItem) {
  const level = (item.proofLevel || item.proof_level || 'not_assessed').toLowerCase();
  const status = (item.status || 'missing').toLowerCase();

  if (level === 'not_a_skill' || status === 'not_a_skill') {
    return {
      label: 'Not a skill requirement',
      bg: '#f1f5f9',
      color: '#475569',
      border: '#cbd5e1',
      icon: CheckCircle2,
    };
  }
  if (level === 'needs_mapping' || status === 'needs_mapping') {
    return {
      label: 'Needs mapping',
      bg: '#fffbeb',
      color: '#92400e',
      border: '#fde68a',
      icon: Clock,
    };
  }

  if (level === 'verified') {
    return {
      label: 'Verified',
      bg: '#ecfdf5',
      color: '#047857',
      border: '#a7f3d0',
      icon: ShieldCheck,
    };
  }
  if (level === 'assessed') {
    return {
      label: status === 'meets' ? 'Assessed (Meets)' : 'Assessed (Partial)',
      bg: '#eff6ff',
      color: '#1d4ed8',
      border: '#bfdbfe',
      icon: CheckCircle2,
    };
  }
  if (level === 'rejected' || status === 'rejected') {
    return {
      label: 'Rejected',
      bg: '#fff1f2',
      color: '#be123c',
      border: '#fecdd3',
      icon: XCircle,
    };
  }
  if (level === 'claimed') {
    return {
      label: 'Claimed',
      bg: '#fef3c7',
      color: '#b45309',
      border: '#fde68a',
      icon: Clock,
    };
  }
  if (status === 'trainable' || item.trainable) {
    return {
      label: 'Trainable Gap',
      bg: '#f5f3ff',
      color: '#6d28d9',
      border: '#ddd6fe',
      icon: Sparkles,
    };
  }
  return {
    label: level === 'not_assessed' ? 'Not Assessed' : 'Missing Proof',
    bg: '#f8fafc',
    color: '#475569',
    border: '#cbd5e1',
    icon: AlertCircle,
  };
}

export function SkillProofBadge({ item }: { item: SkillProofItem }) {
  const cfg = getProofBadgeConfig(item);
  const Icon = cfg.icon;
  return (
    <span
      title={item.reason || cfg.label}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        fontSize: 11,
        fontWeight: 700,
        padding: '3px 9px',
        borderRadius: 999,
        background: cfg.bg,
        color: cfg.color,
        border: `1px solid ${cfg.border}`,
        whiteSpace: 'nowrap',
      }}
    >
      <Icon size={12} />
      {cfg.label}
    </span>
  );
}
