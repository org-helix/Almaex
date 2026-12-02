import type { Metadata } from 'next';
import { Geist } from 'next/font/google';
import './globals.css';

// next/font downloads the font at build time and serves it from this server.
const geist = Geist({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Helix Study',
  description: 'Your Helix Study server.',
  robots: { index: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={geist.className}>
      <body>{children}</body>
    </html>
  );
}
