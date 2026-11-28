import { lazy, useState, type ComponentType, type LazyExoticComponent } from 'react';

// `React.lazy` exige `ComponentType<any>`; as props reais continuam tipadas por `M[K]`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyComponent = ComponentType<any>;

/**
 * Carregamento sob demanda de telas e diálogos pouco usados: o código vai para um arquivo
 * separado e só baixa quando é preciso, deixando a primeira visita mais leve.
 * `React.lazy` pede exportação `default`; os componentes do app são exportações nomeadas.
 */
export function lazyNamed<M extends Record<K, AnyComponent>, K extends keyof M>(
  loader: () => Promise<M>,
  name: K,
): LazyExoticComponent<M[K]> {
  return lazy(() => loader().then((module) => ({ default: module[name] })));
}

/**
 * `true` a partir da primeira vez que `open` fica `true` (e não volta a `false`). Um diálogo
 * carregado sob demanda só monta depois de aberto uma vez e então continua montado, para a
 * animação de fechar e a devolução do foco funcionarem como antes.
 */
export function useOpenedOnce(open: boolean): boolean {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened;
}
