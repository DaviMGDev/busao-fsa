import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans, Space_Grotesk } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-plus-jakarta',
});

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-space-grotesk',
});

export const metadata: Metadata = {
  title: 'Busão FSA — Ônibus de Feira de Santana em Tempo Real',
  description:
    'Mapa em tempo real, paradas próximas, previsão de chegada, planejador de rotas e quadro de horários dos ônibus de Feira de Santana (BA), via API do SIU Mobile.',
  applicationName: 'Busão FSA',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Busão FSA',
  },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#047857' },
    { media: '(prefers-color-scheme: dark)', color: '#090e11' },
  ],
};

const FOUC_SCRIPT = `(function(){try{var m=document.querySelector('meta[name="color-scheme"]');if(m){var v=localStorage.getItem("color-scheme");m.content=(v==="light"||v==="dark")?v:"light dark";}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${plusJakarta.variable} ${spaceGrotesk.variable}`}
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: FOUC_SCRIPT }} />
      </head>
      <body className="font-sans antialiased overflow-hidden">{children}</body>
    </html>
  );
}
