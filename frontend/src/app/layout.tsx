import type { Metadata } from 'next';
import './globals.css';
import './design-system.css';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from '@/contexts/AuthContext';
import { RealtimeProvider } from '@/contexts/RealtimeContext';

const SITE_URL = 'https://genuai-technologies.vercel.app';
const SITE_DESCRIPTION = 'GenuAI is a recruitment platform where candidates submit role-specific evidence and companies make human-led hiring decisions, with verified vacancies and strict company-by-company privacy.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'GenuAI Technologies — AI-Assisted Recruitment and Candidate Assessment',
    template: '%s | GenuAI Technologies',
  },
  description: SITE_DESCRIPTION,
  applicationName: 'GenuAI',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    siteName: 'GenuAI Technologies',
    title: 'GenuAI Technologies — AI-Assisted Recruitment and Candidate Assessment',
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    images: [{ url: '/landing-hero.jpg', alt: 'GenuAI recruitment platform' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'GenuAI Technologies — AI-Assisted Recruitment and Candidate Assessment',
    description: SITE_DESCRIPTION,
    images: ['/landing-hero.jpg'],
  },
  robots: { index: true, follow: true },
};

// Organization and WebSite structured data, rendered on every page.
const orgJsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: 'GenuAI Technologies',
      url: SITE_URL,
      logo: `${SITE_URL}/genuai-logo.jpg`,
      description: SITE_DESCRIPTION,
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      url: SITE_URL,
      name: 'GenuAI Technologies',
      publisher: { '@id': `${SITE_URL}/#organization` },
    },
  ],
};

function StructuredData() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd).replace(/</g, '\\u003c') }}
    />
  );
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap" rel="stylesheet" />
        <link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200" rel="stylesheet" />
      </head>
      <body>
        <AuthProvider>
          <RealtimeProvider>
            <StructuredData />{children}
            <Toaster
              position="top-right"
              toastOptions={{
                style: {
                  background: '#fff',
                  color: '#0f1623',
                  border: '1px solid #e5e8ef',
                  borderRadius: '10px',
                  fontSize: '13.5px',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                },
                success: { iconTheme: { primary: '#a16207', secondary: '#fff' } },
                error: { iconTheme: { primary: '#dc2626', secondary: '#fff' } },
              }}
            />
          </RealtimeProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
