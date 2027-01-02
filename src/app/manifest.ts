import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Busão FSA — Ônibus de Feira de Santana',
    short_name: 'Busão FSA',
    description:
      'Acompanhe ônibus de Feira de Santana em tempo real: paradas próximas, previsões de chegada, rotas no mapa e quadro de horários.',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#111318',
    theme_color: '#1d4ed8',
    lang: 'pt-BR',
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
