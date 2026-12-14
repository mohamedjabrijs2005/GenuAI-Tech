'use client';

import React from 'react';
import { Bell, Clock } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';

export default function AdminNotificationsComingSoonPage() {
  return (
    <div style={{ maxWidth: 720, margin: '40px auto', padding: '32px', background: '#ffffff', borderRadius: 16, border: '1px solid var(--border)', textAlign: 'center' }}>
      <div style={{ width: 48, height: 48, borderRadius: 12, background: '#fffbeb', color: '#b45309', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
        <Bell size={24} />
      </div>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 99, background: '#f1f5f9', color: '#475569', fontSize: 11, fontWeight: 700, marginBottom: 12 }}>
        <Clock size={12} /> COMING SOON
      </div>
      <PageHeader
        title="Admin Notification Center"
        subtitle="Platform-wide admin notification broadcasts and alert subscriptions are coming soon. Use Company Verification, Vacancy Review, and Privacy Moderation queues for active tasks."
        style={{ marginBottom: 0, textAlign: 'center' }}
      />
    </div>
  );
}
