'use client';

import React from 'react';
import Link from 'next/link';
import { ShieldCheck, Gavel, ArrowRight } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';

export default function AdminEvidenceGovernancePage() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 880 }}>
      <PageHeader
        title="Evidence Governance"
        subtitle="Candidate evidence verification is handled per company while platform admins oversee integrity signals and disputed appeals."
      />
      <div className="grid-2">
        <Link href="/admin/disputes" className="card" style={{ textDecoration: 'none', borderTop: '3px solid #b8860b', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', color: '#854d0e', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Gavel size={18} />
          </div>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#1c1917' }}>Verification Appeals</div>
          <p style={{ fontSize: 13, color: '#44403c', lineHeight: 1.5 }}>
            Review candidate appeals contesting rejected or limited evidence decisions across companies.
          </p>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#854d0e' }}>
            Open appeals queue <ArrowRight size={13} />
          </span>
        </Link>

        <Link href="/admin/integrity" className="card" style={{ textDecoration: 'none', borderTop: '3px solid #d4af37', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', color: '#854d0e', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <ShieldCheck size={18} />
          </div>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#1c1917' }}>Integrity Review</div>
          <p style={{ fontSize: 13, color: '#44403c', lineHeight: 1.5 }}>
            Audit non-accusatory assessment and evidence integrity signals flagged across the platform.
          </p>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#854d0e' }}>
            Open integrity queue <ArrowRight size={13} />
          </span>
        </Link>
      </div>
    </div>
  );
}
