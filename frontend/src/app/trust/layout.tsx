import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Trust and Safety',
  description: 'How GenuAI keeps hiring decisions human-led, with evidence-based assessment and clear privacy controls.',
  alternates: { canonical: '/trust' },
  robots: { index: true, follow: true },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
