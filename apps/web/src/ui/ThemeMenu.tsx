import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useI18n } from '../i18n/store';
import {
  PHONE_DEVICE_QUERY,
  PREFERS_LIGHT_QUERY,
  THEME_OPTIONS,
  applyTheme,
  chooseTheme,
  currentTheme,
  msUntilNextThemeChange,
  storedTheme,
  type ThemeOption,
} from './theme';

/**
 * Menu de tema do cabeçalho: Sistema, Claro, Escuro, Nightframe e Automático
 * (pelo horário). O botão mostra o ícone da opção em uso e o nome dela no
 * rótulo. Padrão de divulgação (como o menu da conta): os itens são botões
 * comuns, com `aria-pressed` na opção atual; fecha com Esc, clique fora, Tab
 * para fora ou ao escolher. Em "Sistema", o CSS acompanha o sistema; em
 * "Automático", troca sozinho às 7h e às 19h. A escolha fica só neste navegador.
 */
export function ThemeMenu() {
  const { m } = useI18n();
  const [option, setOption] = useState<ThemeOption>(() => storedTheme() ?? 'system');
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  // Automático: troca na virada e confere de novo ao voltar à aba (o
  // temporizador atrasa com o aparelho suspenso) ou quando a tela muda entre
  // celular e desktop (Nightframe no lugar do escuro no celular).
  useEffect(() => {
    if (option !== 'time') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      applyTheme(currentTheme());
      timer = setTimeout(update, msUntilNextThemeChange(new Date()) + 1000);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') update();
    };
    const queries =
      typeof matchMedia === 'function'
        ? [matchMedia(PREFERS_LIGHT_QUERY), matchMedia(PHONE_DEVICE_QUERY)]
        : [];
    update();
    document.addEventListener('visibilitychange', onVisible);
    for (const query of queries) query.addEventListener('change', update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      for (const query of queries) query.removeEventListener('change', update);
    };
  }, [option]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const label = m.app.themeButton(m.app.themeNames[option]);

  return (
    <div
      className="theme-menu"
      ref={root}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        setOpen(false);
        // Sem rolar: o botão fica no cabeçalho fixo, e o foco rolava a página até a posição dele no fluxo.
        toggle.current?.focus({ preventScroll: true });
      }}
      onBlur={(event) => {
        if (open && !root.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={toggle}
        type="button"
        className="theme-toggle"
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <ThemeIcon option={option} />
      </button>
      <div
        id={panelId}
        className="more-menu__panel theme-menu__panel"
        role="group"
        aria-label={m.app.theme}
        hidden={!open}
      >
        <p className="theme-menu__title" aria-hidden="true">
          {m.app.theme}
        </p>
        {THEME_OPTIONS.map((value) => (
          <button
            key={value}
            type="button"
            className="more-menu__item theme-menu__item"
            aria-pressed={value === option}
            onClick={() => {
              animateThemeChange(toggle.current, () => {
                chooseTheme(value);
                flushSync(() => {
                  setOption(value);
                  setOpen(false);
                });
              });
              toggle.current?.focus({ preventScroll: true });
            }}
          >
            <ThemeIcon option={value} />
            <span className="theme-menu__text">{m.app.themeNames[value]}</span>
            <CheckIcon />
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Troca de tema com um toque visual: o tema novo se revela num círculo que
 * nasce do botão, com a borda esfumada (~420 ms, `styles/transitions.css`, "Troca de tema"). Usa a View
 * Transitions API, como a troca de telas (`routing.ts`): o navegador anima duas
 * fotos da página, sem recalcular o layout a cada quadro, e as transições de cor
 * dos elementos ficam desligadas durante a troca. Sem suporte, com "reduzir
 * movimento" ou com a aba em segundo plano, a troca é imediata.
 */
function animateThemeChange(origin: HTMLElement | null, change: () => void) {
  const reduce =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (typeof document.startViewTransition !== 'function' || reduce || document.hidden || !origin) {
    change();
    return;
  }
  const rect = origin.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = document.documentElement;
  root.style.setProperty('--theme-switch-x', `${x}px`);
  root.style.setProperty('--theme-switch-y', `${y}px`);
  root.style.setProperty('--theme-switch-r', `${Math.ceil(radius)}px`);
  root.dataset.themeSwitch = '';
  const transition = document.startViewTransition(change);
  // Outra troca no meio (tela ou tema) cancela a animação; o tema já foi aplicado.
  transition.ready.catch(() => undefined);
  void transition.finished.finally(() => {
    delete root.dataset.themeSwitch;
  });
}

function ThemeIcon({ option }: { readonly option: ThemeOption }) {
  switch (option) {
    case 'system':
      return <SystemIcon />;
    case 'light':
      return <SunIcon />;
    case 'dark':
      return <MoonIcon />;
    case 'midnight':
      return <NightframeIcon />;
    case 'time':
      return <ClockIcon />;
  }
}

/** Sistema: tela de computador. */
function SystemIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect
        x="3"
        y="4.5"
        width="18"
        height="12"
        rx="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M8.5 20h7M12 16.5V20"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Marca da opção em uso (o CSS só a mostra com `aria-pressed="true"`). */
function CheckIcon() {
  return (
    <svg className="theme-menu__check" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="m5 12.5 4.5 4.5L19 7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Automático: relógio. */
function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M12 7.2V12l3.2 2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M20 14.6A8.2 8.2 0 0 1 9.4 4a8.2 8.2 0 1 0 10.6 10.6z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Nightframe: lua cheia (preenchida) com uma estrela, para diferenciar do escuro. */
function NightframeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M17.5 15.6A7.4 7.4 0 0 1 8 6a7.4 7.4 0 1 0 9.5 9.6z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="m18 3.5.7 1.6 1.6.7-1.6.7L18 8.1l-.7-1.6-1.6-.7 1.6-.7Z" fill="currentColor" />
    </svg>
  );
}
