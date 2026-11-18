import { useState } from 'react';

/** Densidade da grade de cartas (catálogo e busca do editor). */
export type CardSize = 'small' | 'medium' | 'large';

export const CARD_SIZES: readonly CardSize[] = ['small', 'medium', 'large'];

const STORAGE_KEY = 'ga-card-size';

function stored(): CardSize {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'small' || value === 'large' ? value : 'medium';
  } catch {
    return 'medium';
  }
}

/** Tamanho escolhido pelo usuário, lembrado neste navegador (padrão: médio). */
export function useCardSize(): [CardSize, (size: CardSize) => void] {
  const [size, setSize] = useState<CardSize>(stored);
  const update = (next: CardSize) => {
    setSize(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Sem armazenamento: vale só nesta visita.
    }
  };
  return [size, update];
}
