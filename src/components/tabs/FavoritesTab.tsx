'use client';

import { MapPin, Star, Trash2 } from 'lucide-react';
import { formatTransitName } from '@/lib/format-transit';
import type { BusLine, BusStop, FavoriteItem } from '@/lib/types';
import RoutePlate from '../ui/RoutePlate';

interface FavoritesTabProps {
  favorites: FavoriteItem[];
  onSelectStop: (stop: BusStop) => void;
  onSelectLine: (line: BusLine) => void;
  onRemoveFavorite: (item: FavoriteItem) => void;
}

export default function FavoritesTab({
  favorites,
  onSelectStop,
  onSelectLine,
  onRemoveFavorite,
}: FavoritesTabProps) {
  if (favorites.length === 0) {
    return (
      <div className="p-3">
        <div className="rounded-xl app-subtle p-6 text-center">
          <Star className="mx-auto mb-2 h-5 w-5 app-text-muted" strokeWidth={1.5} />
          <p className="text-sm font-medium">Nenhum favorito ainda</p>
          <p className="mt-1 text-xs app-text-muted">
            Toque na estrela em qualquer parada ou linha para acessar rápido aqui
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 p-3">
      <h2 className="px-0.5 text-xs font-medium app-text-muted">
        Favoritos ({favorites.length})
      </h2>
      <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
        {favorites.map((fav) => (
          <li
            key={`${fav.type}-${fav.cod}`}
            className="flex items-center gap-2 px-3 py-2"
          >
            <button
              type="button"
              onClick={() => {
                if (fav.type === 'stop') {
                  onSelectStop({
                    cod: fav.cod,
                    siu: '',
                    nome: fav.nome,
                    lat: fav.lat,
                    lon: fav.lon,
                  });
                } else {
                  onSelectLine({ cod: fav.cod, sgl: fav.sgl, nom: fav.nom });
                }
              }}
              className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
            >
              {fav.type === 'stop' ? (
                <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-md app-subtle app-text-secondary">
                  <MapPin className="h-4 w-4" strokeWidth={1.5} />
                </span>
              ) : (
                <RoutePlate sigla={fav.sgl} variant="solid" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">
                  {formatTransitName(fav.type === 'stop' ? fav.nome : fav.nom)}
                </p>
                <p className="text-xs app-text-muted">
                  {fav.type === 'stop' ? (
                    <>
                      Parada <span className="font-signage">#{fav.cod}</span>
                    </>
                  ) : (
                    <>
                      Linha <span className="font-signage">{fav.sgl}</span>
                    </>
                  )}
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => onRemoveFavorite(fav)}
              aria-label="Remover favorito"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg app-text-muted transition-colors duration-150 app-hover hover:text-[var(--status-error-fg)] md:h-9 md:w-9 cursor-pointer"
            >
              <Trash2 className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
