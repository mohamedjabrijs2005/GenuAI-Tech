import type { Metadata } from 'next';
import './globals.css';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from '@/contexts/AuthContext';

export const metadata: Metadata = {
  title: 'GenuAI Technologies — Structured Recruitment Platform',
  description: 'GenuAI Technologies — Requirement-centered recruitment platform for companies and candidates',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const shortCommitSha = (process.env.NEXT_PUBLIC_COMMIT_SHA || 'dev').slice(0, 7);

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
          {children}
          <footer
            data-testid="build-version-footer"
            style={{
              padding: '8px 16px',
              textAlign: 'center',
              fontSize: 11,
              color: '#64748b',
              background: '#f8fafc',
              borderTop: '1px solid #e5e8ef',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
            }}
          >
            Build: {shortCommitSha}
          </footer>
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
              success: { iconTheme: { primary: '#059669', secondary: '#fff' } },
              error: { iconTheme: { primary: '#dc2626', secondary: '#fff' } },
            }}
          />
        </AuthProvider>
      </body>
    </html>
  );
}
