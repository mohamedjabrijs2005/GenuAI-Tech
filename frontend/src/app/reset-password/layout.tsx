import type { Metadata } from 'next';

// Private or transactional route: keep out of search results.
export const metadata: Metadata = {
  title: 'Reset Password',
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
