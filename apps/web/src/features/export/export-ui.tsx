import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n/store';
import { currentTheme } from '../../ui/theme';
import {
  IMAGE_PRESETS,
  IMAGE_SCALE,
  PRESET_ORDER,
  renderDeckImage,
  type DeckImageInput,
  type DeckImageResult,
  type ImageFonts,
  type ImagePreset,
  type ImageTheme,
} from './deck-image';
import { Bump } from '../../ui/Bump';

/**
 * Peças de exportação compartilhadas pelo deck e pela wantlist: copiar texto,
 * baixar arquivo e a prévia/geração da imagem (formatos, tema, aviso de
 * imagens faltando, baixar e compartilhar).
 */

/** Copia o texto; mostra "Copiado" por alguns segundos. */
export function CopyButton({
  text,
  label,
  secondary = false,
}: {
  readonly text: string;
  readonly label: string;
  /** Visual secundário, quando outra ação da tela é a principal. */
  readonly secondary?: boolean;
}) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const t = useI18n().m.exporter;
  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 2500);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <button
      type="button"
      className={secondary ? 'button button--secondary' : 'button'}
      disabled={!text}
      onClick={() => {
        navigator.clipboard.writeText(text).then(
          () => setState('done'),
          () => setState('failed'),
        );
      }}
    >
      <Bump value={state} className="copy-label">
        {state === 'done' && (
          <svg className="copy-label__check" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="m5 12.5 4.5 4.5L19 7.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
        {state === 'done' ? t.copied : state === 'failed' ? t.copyFailed : label}
      </Bump>
    </button>
  );
}

export function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Nome de arquivo seguro a partir de um nome (deck, wantlist). */
export function fileBase(name: string, fallback: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return base || fallback;
}

/** Tema em uso no site (`ui/theme.ts`) como padrão da imagem; Nightframe usa a imagem escura. */
function currentSiteTheme(): ImageTheme {
  return currentTheme() === 'light' ? 'light' : 'dark';
}

interface ImageExportViewProps {
  /** Conteúdo da imagem do deck; a prévia é refeita quando muda. */
  readonly input?: DeckImageInput;
  /**
   * Desenho próprio no lugar do deck (ex.: tierlist). Memorize a função: a prévia
   * é refeita quando ela muda.
   */
  readonly render?: (
    canvas: HTMLCanvasElement,
    preset: ImagePreset,
    fonts: ImageFonts,
    theme: ImageTheme,
  ) => Promise<DeckImageResult>;
  /** Nome para o leitor de tela e para o compartilhamento. */
  readonly name: string;
  /** Início do nome do arquivo (sem extensão). */
  readonly fileName: string;
  /** Sem o catálogo, as imagens das cartas não estão disponíveis. */
  readonly catalogLoaded: boolean;
  /** Opções próprias (zonas, estatísticas…), entre o tema e os avisos. */
  readonly children?: ReactNode;
  /** Aviso de cartas pequenas demais (padrão: o do deck, que sugere desmarcar zonas). */
  readonly tooSmallText?: string;
  /** Observações abaixo dos avisos (ex.: "o ✓ só aparece em deck válido"). */
  readonly footnote?: ReactNode;
}

export function ImageExportView({
  input,
  render,
  name,
  fileName: base,
  catalogLoaded,
  children,
  tooSmallText,
  footnote,
}: ImageExportViewProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [preset, setPreset] = useState<ImagePreset>('feed');
  const [theme, setTheme] = useState<ImageTheme>(currentSiteTheme);
  const [state, setState] = useState<
    | { phase: 'rendering' }
    | { phase: 'ready'; missing: readonly string[]; tileWidth: number }
    | { phase: 'error'; message: string }
  >({ phase: 'rendering' });
  const [shareError, setShareError] = useState<string | null>(null);
  const t = useI18n().m.exporter;

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let cancelled = false;
    setState({ phase: 'rendering' });
    const style = getComputedStyle(document.documentElement);
    const fonts = {
      body: getComputedStyle(document.body).fontFamily,
      display: style.getPropertyValue('--font-display').trim(),
    };
    document.fonts.ready
      .then(() =>
        render
          ? render(element, preset, fonts, theme)
          : renderDeckImage(element, input!, preset, fonts, theme),
      )
      .then(
        (result) => {
          if (!cancelled) {
            setState({
              phase: 'ready',
              missing: result.missingImages,
              tileWidth: result.tileWidth,
            });
          }
        },
        (error: unknown) => {
          if (!cancelled) {
            setState({
              phase: 'error',
              message: error instanceof Error ? error.message : t.imageError,
            });
          }
        },
      );
    return () => {
      cancelled = true;
    };
  }, [input, render, preset, theme, t]);

  const toBlob = () =>
    new Promise<Blob>((resolve, reject) => {
      const element = canvas.current;
      if (!element) return reject(new Error(t.imageUnavailable));
      element.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error(t.pngFailed))),
        'image/png',
      );
    });
  const fileName = `${base}-${IMAGE_PRESETS[preset].ratio.replace(':', 'x')}.png`;
  const canShare =
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] });

  const ready = state.phase === 'ready';
  // Tamanho real do arquivo: o preset em 2× (`IMAGE_SCALE`).
  const width = IMAGE_PRESETS[preset].width * IMAGE_SCALE;
  const height = IMAGE_PRESETS[preset].height * IMAGE_SCALE;

  return (
    <div className="export-image">
      <div className="export-image__preview">
        <canvas
          ref={canvas}
          className="export-canvas"
          style={{ aspectRatio: `${width} / ${height}` }}
          role="img"
          aria-label={t.previewLabel(name, `${width}×${height}`)}
        />
        {state.phase === 'rendering' && <p className="muted small">{t.rendering}</p>}
      </div>
      <div className="export-image__options">
        <fieldset className="export-presets">
          <legend className="field__label">{t.imageFormat}</legend>
          {PRESET_ORDER.map((p) => (
            <label key={p} className="export-preset">
              <input
                type="radio"
                name="image-preset"
                checked={preset === p}
                onChange={() => setPreset(p)}
              />
              <span>
                {t.presets[p]}
                <span className="muted small"> {IMAGE_PRESETS[p].ratio}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="export-presets">
          <legend className="field__label">{t.imageTheme}</legend>
          {(['dark', 'light'] as const).map((value) => (
            <label key={value} className="export-preset">
              <input
                type="radio"
                name="image-theme"
                checked={theme === value}
                onChange={() => setTheme(value)}
              />
              <span>{value === 'dark' ? t.themeDark : t.themeLight}</span>
            </label>
          ))}
        </fieldset>
        {children}
        {!catalogLoaded && <p className="alert small">{t.noCatalog}</p>}
        {state.phase === 'error' && (
          <p className="alert alert--error" role="alert">
            {state.message}
          </p>
        )}
        {ready && state.missing.length > 0 && (
          <p className="alert small" role="status">
            {t.missingImages(state.missing)}
          </p>
        )}
        {ready && state.tileWidth < 80 && (
          <p className="alert small" role="status">
            {tooSmallText ?? t.tooSmall}
          </p>
        )}
        {footnote}
        <div className="export-actions">
          <button
            type="button"
            className="button"
            disabled={!ready}
            onClick={() => void toBlob().then((blob) => download(blob, fileName))}
          >
            {t.downloadImage}
          </button>
          {canShare && (
            <button
              type="button"
              className="button button--secondary"
              disabled={!ready}
              onClick={() => {
                setShareError(null);
                void toBlob()
                  .then((blob) =>
                    navigator.share({
                      files: [new File([blob], fileName, { type: 'image/png' })],
                      title: name,
                    }),
                  )
                  .catch((error: unknown) => {
                    if (!(error instanceof DOMException && error.name === 'AbortError')) {
                      setShareError(t.shareFailed);
                    }
                  });
              }}
            >
              {t.share}
            </button>
          )}
        </div>
        {shareError && <p className="alert small">{shareError}</p>}
        <p className="muted small">{t.sizeNote(`${width}×${height}`)}</p>
      </div>
    </div>
  );
}
