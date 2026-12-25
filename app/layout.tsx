import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';

const geist = localFont({
  src: '../node_modules/next/dist/next-devtools/server/font/geist-latin.woff2',
  weight: '100 900',
  variable: '--font-geist',
  display: 'swap',
});
const playfair = localFont({
  src: '../node_modules/@fontsource-variable/playfair-display/files/playfair-display-latin-wght-italic.woff2',
  weight: '400 900',
  style: 'italic',
  variable: '--font-playfair',
  display: 'swap',
});
const bricolage = localFont({
  src: '../node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-standard-normal.woff2',
  weight: '200 800',
  variable: '--font-loader-wordmark',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Sweet Rascal | Restaurant Billing',
  description: 'Dining orders, guests and billing for Sweet Rascal, Yercaud.',
  icons: { icon: { url: '/icons/heart-mark.svg', type: 'image/svg+xml' }, apple: '/icons/heart-apple-180.png' },
  appleWebApp: { capable: true, title: 'Sweet Rascal', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#75201d',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en-IN" className={geist.variable + ' ' + playfair.variable + ' ' + bricolage.variable}><body>{children}</body></html>;
}

