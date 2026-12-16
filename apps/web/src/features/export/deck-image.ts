/**
 * Geração da imagem da decklist com o `<canvas>` nativo (sem dependências).
 * As imagens oficiais vêm de api.gatcg.com, que responde com
 * `Access-Control-Allow-Origin: *`; carregadas com `crossOrigin = 'anonymous'`,
 * o canvas não fica "contaminado" e pode ser exportado como PNG.
 *
 * Layouts inspirados nas referências do usuário (`referências/ref_exported_*`):
 * cabeçalho com a carta principal, grade por zona com ×N, painel de
 * estatísticas e rodapé. Visual do tema do site, "Arquivo noturno"
 * (`styles/tokens.css`): grafite com brilho dourado, títulos em Cinzel e a arte do
 * Champion ao fundo do cabeçalho (como na lista de decks); há variante clara.
 *
 * Qualidade (2026-11-24): o canvas sai sempre em 2× (`IMAGE_SCALE`), com o
 * layout em unidades lógicas; as cartas são reduzidas em etapas com suavização
 * alta (`image-resample.ts`) e a arte do cabeçalho, que a fonte de 500×700 não
 * consegue preencher nítida, ganha um desfoque intencional.
 */

import { elementColor } from '../stats/element-colors';
import { naturalSize, resample } from './image-resample';

/** Pixels físicos por unidade lógica: a imagem exportada tem o dobro do tamanho do preset. */
export const IMAGE_SCALE = 2;

/**
 * Força do desfoque da arte do cabeçalho: a arte é reduzida a esta fração do
 * tamanho final (em pixels físicos) e ampliada de volta com suavização alta.
 */
const BANNER_BLUR_FRACTION = 1 / 12;

export type ImagePreset = 'stories' | 'feed' | 'square' | 'wide';

/**
 * Formatos que o desenho aceita: os da exportação e o da prévia de link curto
 * (1200×630, Open Graph; spec 03), que não aparece na escolha do usuário.
 */
export type RenderPreset = ImagePreset | 'link';

/** Tema da imagem: o mesmo par claro/escuro do site. */
export type ImageTheme = 'dark' | 'light';

/** Fontes do site: corpo (sistema) e títulos (Cinzel, `--font-display`). */
export interface ImageFonts {
  readonly body: string;
  readonly display: string;
}

/** Dimensões de cada formato; os nomes ficam nas mensagens (`exporter.presets`). */
export const IMAGE_PRESETS: Readonly<
  Record<RenderPreset, { ratio: string; width: number; height: number }>
> = {
  stories: { ratio: '9:16', width: 1080, height: 1920 },
  feed: { ratio: '4:5', width: 1080, height: 1350 },
  square: { ratio: '1:1', width: 1080, height: 1080 },
  wide: { ratio: '16:9', width: 1600, height: 900 },
  link: { ratio: '1.91:1', width: 1200, height: 630 },
};

export const PRESET_ORDER: readonly ImagePreset[] = ['stories', 'feed', 'square', 'wide'];

export interface ImageTile {
  readonly name: string;
  readonly quantity: number;
  readonly imageUrl: string | null;
  /** Linha extra sob o nome (ex.: versão pedida e observação, na wantlist). */
  readonly detail?: string | null;
}

export interface ImageSection {
  readonly label: string;
  readonly count: number;
  /** Informação extra no rótulo (ex.: pontos do sideboard). */
  readonly detail: string | null;
  readonly tiles: readonly ImageTile[];
}

export interface ImageCount {
  readonly label: string;
  readonly count: number;
  readonly note: string | null;
  /** Destaque visual (Floating Memory). */
  readonly highlight: boolean;
}

export interface ImageElement {
  /** Valor da API (ex.: `WATER`), usado para a cor. */
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly percent: number;
}

/**
 * Painel no estilo dos sites de resultados competitivos: contagens do Main
 * Deck (Floating Memory e tipos) e elementos com %. A curva de custo é
 * secundária (linha compacta no título).
 */
export interface ImageStats {
  /** Título do painel já no idioma (ex.: "MAIN DECK · 60 CARDS"). */
  readonly title: string;
  /** Título da legenda de elementos ("Elements"). */
  readonly elementsTitle: string;
  /** "Average cost 2.1" (ou só "Cost" sem média), no idioma. */
  readonly averageLabel: string;
  readonly typesHidden: (n: number) => string;
  readonly others: (n: number) => string;
  /** Percentual no formato do idioma, com o sinal (ex.: "37%", "7.5%"). */
  readonly percent: (value: number) => string;
  readonly total: number;
  readonly unknown: number;
  readonly counts: readonly ImageCount[];
  readonly elements: readonly ImageElement[];
  readonly curve: readonly { label: string; count: number }[];
  readonly average: number | null;
}

/**
 * Painel simples de contagens (ex.: raridade na wantlist): título e blocos
 * "número + rótulo", no mesmo visual das contagens do painel de estatísticas.
 */
export interface ImageSummary {
  /** Título já no idioma (ex.: "RARIDADE"). */
  readonly title: string;
  readonly items: readonly ImageCount[];
  /** Rótulo do bloco "+N" quando nem todos os itens cabem. */
  readonly hidden: (n: number) => string;
}

export interface DeckImageInput {
  readonly title: string;
  /** Champion de destaque e classe (ex.: "Silvie, Slime Sovereign · Tamer"). */
  readonly subtitle: string | null;
  readonly cardCount: string;
  /** Texto do selo do cabeçalho: o formato do deck, ou "Wantlist". */
  readonly badge: string;
  /** `true` só quando a validação completa deu "válido" (selo com ✓). */
  readonly valid: boolean;
  readonly date: string;
  readonly hero: ImageTile | null;
  readonly sections: readonly ImageSection[];
  readonly stats: ImageStats | null;
  /** Painel de contagens no lugar das estatísticas (usado quando `stats` é `null`). */
  readonly summary?: ImageSummary | null;
  /** Rodapé (créditos) no idioma. */
  readonly footer: string;
  /**
   * Número de chamada do deck (`features/decks/call-number.ts`). Com ele, a marca do rodapé
   * vira um ex-libris: plaquinha de filete duplo com a marca, o nome do site e o número.
   */
  readonly callNumber?: string;
  readonly canvasUnavailable: string;
}

export interface DeckImageResult {
  /** Cartas cuja imagem não pôde ser carregada (desenhadas com o nome). */
  readonly missingImages: readonly string[];
  /** Largura final das cartas na grade, em px lógicos (para avisar se ficou pequena). */
  readonly tileWidth: number;
}

/**
 * Cores da imagem: cópia dos tokens de `styles/tokens.css` (o canvas não lê as
 * variáveis CSS de um tema que não está aplicado). Ao mudar os tokens,
 * atualize aqui.
 */
export interface Palette {
  readonly bg: string;
  readonly glow: string;
  readonly surface: string;
  readonly surface2: string;
  readonly surface3: string;
  readonly border: string;
  readonly text: string;
  readonly muted: string;
  readonly accent: string;
  readonly accentSoft: string;
  readonly accentLine: string;
  readonly ok: string;
  readonly okSoft: string;
  /** Derrota e empate na imagem do torneio (`--error`, `--warn`). */
  readonly error: string;
  readonly warn: string;
  /** Opacidade da arte do Champion ao fundo do cabeçalho. */
  readonly artAlpha: number;
  readonly shadow: string;
  /** Barras vazias da curva de custo. */
  readonly empty: string;
}

/** Paletas da imagem (também usadas pela imagem da tierlist). */
export const PALETTES: Readonly<Record<ImageTheme, Palette>> = {
  dark: {
    bg: '#10131b',
    glow: 'rgba(217, 184, 103, 0.12)',
    surface: '#171b26',
    surface2: '#1f2432',
    surface3: '#282e3f',
    border: '#2b3144',
    text: '#ece6d6',
    muted: '#a9a293',
    accent: '#d9b867',
    accentSoft: 'rgba(217, 184, 103, 0.14)',
    accentLine: 'rgba(217, 184, 103, 0.45)',
    ok: '#5ccb97',
    okSoft: 'rgba(92, 203, 151, 0.14)',
    error: '#f27f7f',
    warn: '#e7bd52',
    artAlpha: 0.34,
    shadow: 'rgba(0, 0, 0, 0.6)',
    empty: 'rgba(236, 230, 214, 0.16)',
  },
  light: {
    bg: '#f3efe6',
    glow: 'rgba(120, 91, 14, 0.09)',
    surface: '#fffdf8',
    surface2: '#f2ecdf',
    surface3: '#e8e0cd',
    border: '#ddd3bd',
    text: '#211e18',
    muted: '#5b5547',
    accent: '#785b0e',
    accentSoft: 'rgba(120, 91, 14, 0.11)',
    accentLine: 'rgba(120, 91, 14, 0.4)',
    ok: '#167347',
    okSoft: 'rgba(22, 115, 71, 0.1)',
    error: '#b42f2f',
    warn: '#7a5c00',
    artAlpha: 0.2,
    shadow: 'rgba(40, 30, 10, 0.3)',
    empty: 'rgba(33, 30, 24, 0.16)',
  },
};

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

export function loadImage(url: string): Promise<HTMLImageElement | null> {
  let cached = imageCache.get(url);
  if (!cached) {
    cached = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
    imageCache.set(url, cached);
    // Falhas não ficam em cache: uma nova tentativa pode funcionar.
    void cached.then((img) => {
      if (!img) imageCache.delete(url);
    });
  }
  return cached;
}

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Espaçamento entre letras, onde o navegador oferece `letterSpacing` no canvas. */
export function setTracking(ctx: CanvasRenderingContext2D, px: number) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`;
}

/** Texto numa linha: reduz a fonte até `minSize` e, se preciso, corta com "…". */
export function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  size: number,
  weight: number,
  family: string,
  minSize = size * 0.6,
): string {
  let current = size;
  ctx.font = `${weight} ${current}px ${family}`;
  while (ctx.measureText(text).width > maxWidth && current > minSize) {
    current -= 1;
    ctx.font = `${weight} ${current}px ${family}`;
  }
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/** Emblema do app (o desenho de `ui/BrandMark.tsx`): carta com um losango, `size`×`size`. */
export function drawBrandMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  const k = size / 32;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2 * k;
  roundRect(ctx, x + 9 * k, y + 5 * k, 14 * k, 22 * k, 2.5 * k);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + 16 * k, y + 10 * k);
  ctx.lineTo(x + 19.4 * k, y + 16 * k);
  ctx.lineTo(x + 16 * k, y + 22 * k);
  ctx.lineTo(x + 12.6 * k, y + 16 * k);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Arte do Champion ao fundo do cabeçalho: recorte da área de ilustração da
 * carta oficial (sem a moldura), desfocada, translúcida e
 * desfeita na cor do fundo para baixo.
 */
function drawBannerArt(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  colors: Palette,
  scale: number,
) {
  const { w: iw, h: ih } = naturalSize(img);
  // Ilustração: ~84% da largura e de ~17% a ~53% da altura da carta, abaixo
  // do nome, do custo/nível e do elemento (que ficam no topo da moldura).
  let sw = iw * 0.84;
  let sh = (sw * h) / w;
  if (sh > ih * 0.36) {
    sh = ih * 0.36;
    sw = (sh * w) / h;
  }
  const sx = (iw - sw) / 2;
  const sy = Math.max(ih * 0.17, ih * 0.34 - sh / 2);
  // Desfoque intencional: reduz o recorte com qualidade e amplia de volta
  // suavizado. Sem `ctx.filter` (suporte desigual entre navegadores).
  const small = resample(
    img,
    { x: sx, y: sy, w: sw, h: sh },
    Math.max(16, w * scale * BANNER_BLUR_FRACTION),
    Math.max(9, h * scale * BANNER_BLUR_FRACTION),
  );
  ctx.save();
  ctx.globalAlpha = colors.artAlpha;
  ctx.drawImage(small, 0, 0, w, h);
  ctx.restore();
  const fade = ctx.createLinearGradient(0, h * 0.25, 0, h);
  fade.addColorStop(0, withAlpha(colors.bg, 0));
  fade.addColorStop(1, colors.bg);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);
}

/** `#rrggbb` → `rgba(r, g, b, a)` (gradientes que somem na cor do fundo). */
export function withAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export const CARD_RATIO = 7 / 5; // imagens oficiais 500×700

interface GridLayout {
  readonly tileW: number;
  readonly cols: number;
  readonly gap: number;
  readonly labelH: number;
  readonly nameH: number;
}

/** Maior largura de carta que faz todas as seções caberem na área. */
function fitGrid(
  sections: readonly ImageSection[],
  areaW: number,
  areaH: number,
  u: number,
): GridLayout {
  const gap = Math.round(12 * u);
  const labelH = Math.round(42 * u);
  // Com linha de detalhe (versão/observação), cada carta reserva duas linhas de texto.
  const hasDetail = sections.some((s) => s.tiles.some((t) => t.detail));
  const layoutFor = (tileW: number): GridLayout & { height: number } => {
    const cols = Math.max(1, Math.floor((areaW + gap) / (tileW + gap)));
    const nameH = Math.round(Math.max(14 * u, tileW * 0.12) * (hasDetail ? 2.4 : 1.35));
    const rowH = tileW * CARD_RATIO + nameH + gap;
    const height = sections.reduce(
      (h, s) => h + labelH + Math.ceil(s.tiles.length / cols) * rowH,
      0,
    );
    return { tileW, cols, gap, labelH, nameH, height };
  };
  let lo = 30 * u;
  let hi = Math.min(areaW / 3, 240 * u);
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (layoutFor(mid).height <= areaH) lo = mid;
    else hi = mid;
  }
  return layoutFor(Math.floor(lo));
}

export async function renderDeckImage(
  canvas: HTMLCanvasElement,
  input: DeckImageInput,
  preset: RenderPreset,
  fonts: ImageFonts,
  theme: ImageTheme = 'dark',
  scale: number = IMAGE_SCALE,
): Promise<DeckImageResult> {
  const { width: W, height: H } = IMAGE_PRESETS[preset];
  const colors = PALETTES[theme];
  // A prévia de link (1200×630) usa o layout largo, em escala menor.
  const wide = preset === 'wide' || preset === 'link';
  const u = wide ? H / 900 : W / 1080;
  const pad = Math.round(56 * u);
  const family = fonts.body || 'system-ui, sans-serif';
  const display = fonts.display || 'Georgia, serif';
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(input.canvasUnavailable);
  // Mudar width/height zera o estado do contexto: escala e suavização vêm depois.
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // A Cinzel só é baixada quando usada: garante que esteja pronta para o canvas.
  try {
    await document.fonts.load(`600 48px ${display}`);
  } catch {
    // Sem a fonte, o canvas usa as alternativas da pilha (Georgia, serif).
  }

  // Carrega todas as imagens antes de desenhar (falhas viram placeholders).
  const urls = new Set<string>();
  if (input.hero?.imageUrl) urls.add(input.hero.imageUrl);
  for (const s of input.sections) for (const t of s.tiles) if (t.imageUrl) urls.add(t.imageUrl);
  const images = new Map<string, HTMLImageElement | null>();
  await Promise.all([...urls].map(async (url) => images.set(url, await loadImage(url))));
  const missing = new Set<string>();
  // Cartas reduzidas com qualidade, por URL e tamanho físico; vale só nesta renderização.
  const sampled = new Map<string, HTMLCanvasElement>();
  const sharp = (url: string, img: HTMLImageElement, w: number, h: number) => {
    const pw = Math.round(w * scale);
    const ph = Math.round(h * scale);
    const key = `${url}@${pw}x${ph}`;
    let out = sampled.get(key);
    if (!out) {
      const { w: iw, h: ih } = naturalSize(img);
      out = resample(img, { x: 0, y: 0, w: iw, h: ih }, pw, ph);
      sampled.set(key, out);
    }
    return out;
  };

  // ---------- Medidas do cabeçalho (antes de desenhar, para a faixa de arte) ----------
  const headerX = pad;
  const headerY = pad;
  const heroH = Math.round((preset === 'stories' ? 330 : preset === 'square' ? 170 : 210) * u);
  const heroW = input.hero ? Math.round(heroH / CARD_RATIO) : 0;
  const textX = headerX + heroW + (input.hero ? 36 * u : 0);
  const textMax = (wide ? 520 * u : W - pad) - textX;
  const titleSize = (wide ? 50 : 60) * u;
  const eyebrowH = 40 * u;
  const subtitleH = input.subtitle ? 40 * u : 0;
  const blockH = eyebrowH + titleSize * 1.18 + subtitleH + 44 * u + 38 * u;
  const textTop = headerY + Math.max(0, (heroH - blockH) / 2);
  const badgeTop = textTop + eyebrowH + titleSize * 1.18 + subtitleH + 44 * u;
  const headerBottom = headerY + Math.max(heroH, badgeTop + (wide ? 84 : 40) * u - headerY);
  // No 16:9 o cabeçalho ocupa só a coluna da esquerda.
  const columnW = wide ? 560 * u : W;
  const bannerH = headerBottom + 48 * u;

  // ---------- Fundo ----------
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, W, H);
  const heroImg = input.hero?.imageUrl ? images.get(input.hero.imageUrl) : null;
  if (heroImg) {
    drawBannerArt(ctx, heroImg, columnW, bannerH, colors, scale);
    if (wide) {
      const edge = ctx.createLinearGradient(columnW - 180 * u, 0, columnW, 0);
      edge.addColorStop(0, withAlpha(colors.bg, 0));
      edge.addColorStop(1, colors.bg);
      ctx.fillStyle = edge;
      ctx.fillRect(columnW - 180 * u, 0, 180 * u, bannerH);
    }
  }
  // Brilho dourado discreto no topo, como no `body` do site.
  const glowR = Math.max(W, H) * 0.7;
  const glow = ctx.createRadialGradient(W / 2, -H * 0.1, 0, W / 2, -H * 0.1, glowR);
  glow.addColorStop(0, colors.glow);
  glow.addColorStop(1, withAlpha(colors.bg, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Moldura fina, com um filete dourado no topo.
  const inset = 18 * u;
  roundRect(ctx, inset, inset, W - 2 * inset, H - 2 * inset, 18 * u);
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = Math.max(1, 1.5 * u);
  ctx.stroke();
  const filet = ctx.createLinearGradient(inset, 0, W - inset, 0);
  filet.addColorStop(0, withAlpha(colors.bg, 0));
  filet.addColorStop(0.5, colors.accent);
  filet.addColorStop(1, withAlpha(colors.bg, 0));
  ctx.fillStyle = filet;
  ctx.fillRect(inset + 60 * u, inset - 1 * u, W - 2 * inset - 120 * u, 2 * u);

  const cardRadius = (w: number) => Math.max(4, w * 0.045);

  const drawCard = (tile: ImageTile, x: number, y: number, w: number, featured = false) => {
    const h = w * CARD_RATIO;
    const img = tile.imageUrl ? images.get(tile.imageUrl) : null;
    if (featured) {
      ctx.save();
      ctx.shadowColor = colors.shadow;
      ctx.shadowBlur = 32 * u;
      ctx.shadowOffsetY = 12 * u;
      roundRect(ctx, x, y, w, h, cardRadius(w));
      ctx.fillStyle = colors.surface;
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    roundRect(ctx, x, y, w, h, cardRadius(w));
    ctx.clip();
    if (img && tile.imageUrl) ctx.drawImage(sharp(tile.imageUrl, img, w, h), x, y, w, h);
    else {
      missing.add(tile.name);
      ctx.fillStyle = colors.surface3;
      ctx.fillRect(x, y, w, h);
      drawBrandMark(ctx, x + w * 0.3, y + h * 0.2, w * 0.4, colors.accentLine);
      ctx.fillStyle = colors.muted;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fitText(ctx, tile.name, w * 0.9, w * 0.1, 600, family), x + w / 2, y + h * 0.66);
    }
    ctx.restore();
    roundRect(ctx, x, y, w, h, cardRadius(w));
    ctx.strokeStyle = featured ? colors.accentLine : colors.border;
    ctx.lineWidth = Math.max(1, featured ? 1.5 * u : u);
    ctx.stroke();
  };

  // Quantidade como no editor (`.deck-tile__qty`): fundo da superfície, borda dourada.
  const drawQuantity = (n: number, x: number, y: number, w: number) => {
    const size = Math.max(16 * u, w * 0.2);
    ctx.font = `700 ${size * 0.6}px ${family}`;
    const text = `×${n}`;
    const bw = Math.max(size, ctx.measureText(text).width + size * 0.45);
    const bx = x + w - bw - w * 0.05;
    const by = y + w * CARD_RATIO - size - w * 0.05;
    roundRect(ctx, bx, by, bw, size, size * 0.24);
    ctx.fillStyle = colors.surface;
    ctx.fill();
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = Math.max(1, 1.5 * u);
    ctx.stroke();
    ctx.fillStyle = colors.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + bw / 2, by + size / 2 + 1);
  };

  // ---------- Cabeçalho ----------
  if (input.hero) drawCard(input.hero, headerX, headerY, heroW, true);
  let ty = textTop;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  drawBrandMark(ctx, textX - 5 * u, ty - 2 * u, 30 * u, colors.accent);
  ctx.fillStyle = colors.accent;
  ctx.font = `600 ${19 * u}px ${display}`;
  setTracking(ctx, 3 * u);
  ctx.fillText('GRAND ARCHIVE TCG', textX + 30 * u, ty + 13 * u);
  setTracking(ctx, 0);
  ty += eyebrowH;
  ctx.textBaseline = 'top';
  ctx.fillStyle = colors.text;
  ctx.fillText(fitText(ctx, input.title, textMax, titleSize, 600, display, 28 * u), textX, ty);
  ty += titleSize * 1.18;
  if (input.subtitle) {
    ctx.fillStyle = colors.text;
    ctx.fillText(fitText(ctx, input.subtitle, textMax, 27 * u, 600, family), textX, ty);
    ty += subtitleH;
  }
  ctx.fillStyle = colors.muted;
  ctx.fillText(fitText(ctx, input.cardCount, textMax, 25 * u, 400, family), textX, ty);
  ty += 44 * u;

  // Selo do formato como na lista de decks (✓ só se a validação completa deu "válido").
  const badge = (input.valid ? '✓ ' : '') + input.badge.toUpperCase();
  ctx.font = `700 ${17 * u}px ${family}`;
  setTracking(ctx, 1.5 * u);
  const bw = ctx.measureText(badge).width + 34 * u;
  roundRect(ctx, textX, ty, bw, 38 * u, 19 * u);
  ctx.fillStyle = input.valid ? colors.okSoft : colors.surface;
  ctx.fill();
  ctx.strokeStyle = input.valid ? colors.ok : colors.border;
  ctx.lineWidth = Math.max(1, u);
  ctx.stroke();
  ctx.fillStyle = input.valid ? colors.ok : colors.text;
  ctx.textBaseline = 'middle';
  ctx.fillText(badge, textX + 17 * u, ty + 19 * u + 1);
  setTracking(ctx, 0);
  ctx.font = `400 ${21 * u}px ${family}`;
  ctx.fillStyle = colors.muted;
  if (wide) {
    ctx.textBaseline = 'top';
    ctx.fillText(input.date, textX, ty + 54 * u);
  } else ctx.fillText(input.date, textX + bw + 20 * u, ty + 19 * u + 1);
  ctx.textBaseline = 'top';

  // ---------- Rodapé ----------
  const footerH = 44 * u;
  const footerY = H - pad - footerH;
  const footerRight = wide ? 520 * u : W - pad;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  // No 16:9 a coluna é estreita: crédito numa segunda linha.
  const brandY = wide ? footerY : footerY + footerH / 2;
  // Ex-libris (etiqueta de posse dos livros): com o número de chamada, a marca ganha uma
  // plaquinha de filete duplo, o único ornamento da imagem, fechando a lista.
  const plate = input.callNumber ? 20 * u : 0;
  drawBrandMark(ctx, pad - 6 * u + plate, brandY - 17 * u, 34 * u, colors.accent);
  const brandX = pad + 32 * u + plate;
  ctx.font = `600 ${24 * u}px ${display}`;
  setTracking(ctx, 0.5 * u);
  // Nome do site (rebrand "Archivist", 2026-11-18), em dourado como no cabeçalho.
  ctx.fillStyle = colors.accent;
  ctx.fillText('Archivist', brandX, brandY);
  let plateRight = brandX + ctx.measureText('Archivist').width;
  setTracking(ctx, 0);
  if (input.callNumber) {
    ctx.font = `400 ${15 * u}px ${family}`;
    setTracking(ctx, 2 * u);
    ctx.fillStyle = colors.muted;
    const callX = plateRight + 22 * u;
    ctx.fillText(input.callNumber, callX, brandY + 1 * u);
    plateRight = callX + ctx.measureText(input.callNumber).width;
    setTracking(ctx, 0);
    // Alinhada à esquerda com o painel de estatísticas e a grade.
    const px = pad;
    const ph = 46 * u;
    const py = brandY - ph / 2;
    const pw = plateRight + plate - px;
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = Math.max(1, u);
    ctx.strokeRect(px, py, pw, ph);
    ctx.strokeRect(px + 4 * u, py + 4 * u, pw - 8 * u, ph - 8 * u);
  }
  ctx.textAlign = wide ? 'left' : 'right';
  ctx.font = `400 ${17 * u}px ${family}`;
  ctx.fillStyle = colors.muted;
  ctx.fillText(
    input.footer,
    wide ? pad : footerRight,
    wide ? footerY + footerH : footerY + footerH / 2,
  );
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // ---------- Estatísticas ----------
  let statsTop = footerY;
  if (input.stats) {
    const statsH = Math.round((wide ? 380 : 226) * u);
    const sx = pad;
    const sw = (wide ? 520 * u : W - pad) - pad;
    const sy = wide ? headerBottom + 36 * u : footerY - 28 * u - statsH;
    drawStats(
      ctx,
      input.stats,
      { x: sx, y: sy, w: sw, h: statsH },
      u,
      family,
      display,
      colors,
      wide,
    );
    if (!wide) statsTop = sy;
  } else if (input.summary && input.summary.items.length > 0) {
    const sx = pad;
    const sw = (wide ? 520 * u : W - pad) - pad;
    const sh = summaryHeight(ctx, input.summary, sw, u, family, display, wide ? 6 : 2);
    const sy = wide ? headerBottom + 36 * u : footerY - 28 * u - sh;
    drawSummary(
      ctx,
      input.summary,
      { x: sx, y: sy, w: sw, h: sh },
      u,
      family,
      display,
      colors,
      wide ? 6 : 2,
    );
    if (!wide) statsTop = sy;
  }

  // ---------- Grade de cartas por zona ----------
  const gridX = wide ? 560 * u : pad;
  const gridY = wide ? pad : headerBottom + 30 * u;
  const gridW = W - pad - gridX;
  const gridH = (wide ? H - pad : statsTop - 24 * u) - gridY;
  const layout = fitGrid(input.sections, gridW, gridH, u);
  // A sobra de largura vai para o vão entre as colunas (até 1,5× o vão normal), para a grade
  // ocupar a largura inteira e alinhar com a carta do topo, o painel e o ex-libris. Só se
  // sobrar mais que isso (poucas colunas), a grade fica centrada.
  const spread = layout.cols > 1 ? (gridW - layout.cols * layout.tileW) / (layout.cols - 1) : 0;
  const gapX = spread >= layout.gap && spread <= layout.gap * 1.5 ? spread : layout.gap;
  const rowW = (n: number) => n * (layout.tileW + gapX) - gapX;
  // A sobra de altura fica dividida acima e abaixo da grade (antes ia toda para baixo, e o vão
  // até o painel ficava o dobro do vão até o cabeçalho).
  const rowH = layout.tileW * CARD_RATIO + layout.nameH + layout.gap;
  const usedH =
    input.sections.reduce(
      (sum, section) => sum + layout.labelH + Math.ceil(section.tiles.length / layout.cols) * rowH,
      0,
    ) - layout.gap;
  let y = gridY + (wide ? 0 : Math.max(0, (gridH - usedH) / 2));
  for (const section of input.sections) {
    const x0 = gridX + (gridW - rowW(layout.cols)) / 2;
    const midY = y + layout.labelH / 2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${20 * u}px ${display}`;
    setTracking(ctx, 1.5 * u);
    ctx.fillStyle = colors.accent;
    const label = section.label.toUpperCase();
    ctx.fillText(label, x0, midY);
    const lw = ctx.measureText(label).width;
    setTracking(ctx, 0);
    ctx.font = `600 ${19 * u}px ${family}`;
    ctx.fillStyle = colors.muted;
    const count = section.detail ? `${section.count} · ${section.detail}` : String(section.count);
    ctx.fillText(count, x0 + lw + 12 * u, midY);
    // Filete dourado até o fim da linha, como um índice de arquivo.
    const ruleX = x0 + lw + 12 * u + ctx.measureText(count).width + 16 * u;
    const ruleEnd = x0 + rowW(layout.cols);
    if (ruleEnd - ruleX > 24 * u) {
      const rule = ctx.createLinearGradient(ruleX, 0, ruleEnd, 0);
      rule.addColorStop(0, colors.accentLine);
      rule.addColorStop(1, withAlpha(colors.bg, 0));
      ctx.fillStyle = rule;
      ctx.fillRect(ruleX, midY, ruleEnd - ruleX, Math.max(1, u));
    }
    y += layout.labelH;
    section.tiles.forEach((tile, i) => {
      const col = i % layout.cols;
      const row = Math.floor(i / layout.cols);
      const x = x0 + col * (layout.tileW + gapX);
      const ty2 = y + row * (layout.tileW * CARD_RATIO + layout.nameH + layout.gap);
      drawCard(tile, x, ty2, layout.tileW);
      drawQuantity(tile.quantity, x, ty2, layout.tileW);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = colors.text;
      const nameSize = Math.max(13 * u, layout.tileW * 0.105);
      ctx.fillText(
        fitText(
          ctx,
          tile.name,
          layout.tileW + layout.gap * 0.6,
          nameSize,
          500,
          family,
          nameSize * 0.75,
        ),
        x + layout.tileW / 2,
        ty2 + layout.tileW * CARD_RATIO + 5 * u,
      );
      if (tile.detail) {
        ctx.fillStyle = colors.muted;
        const detailSize = nameSize * 0.85;
        ctx.fillText(
          fitText(
            ctx,
            tile.detail,
            layout.tileW + layout.gap * 0.6,
            detailSize,
            500,
            family,
            detailSize * 0.75,
          ),
          x + layout.tileW / 2,
          ty2 + layout.tileW * CARD_RATIO + 5 * u + nameSize * 1.2,
        );
      }
    });
    y +=
      Math.ceil(section.tiles.length / layout.cols) *
      (layout.tileW * CARD_RATIO + layout.nameH + layout.gap);
  }

  sampled.clear(); // não retém canvases entre exportações
  return { missingImages: [...missing], tileWidth: layout.tileW };
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function drawStats(
  ctx: CanvasRenderingContext2D,
  stats: ImageStats,
  { x, y, w, h }: Box,
  u: number,
  family: string,
  display: string,
  colors: Palette,
  stacked: boolean,
) {
  // Painel como os do site: superfície, borda e filete dourado no topo.
  roundRect(ctx, x, y, w, h, 16 * u);
  ctx.fillStyle = colors.surface;
  ctx.fill();
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = Math.max(1, u);
  ctx.stroke();
  ctx.fillStyle = colors.accentLine;
  ctx.fillRect(x + 22 * u, y, Math.min(120 * u, w / 3), Math.max(1.5, 2 * u));

  const inner = 22 * u;
  const left = x + inner;
  const right = x + w - inner;
  const top = y + inner;

  // Título: escopo à esquerda; curva de custo compacta (secundária) à direita.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${17 * u}px ${display}`;
  setTracking(ctx, 1.2 * u);
  ctx.fillStyle = colors.accent;
  const scope = stats.title;
  ctx.fillText(scope, left, top + 12 * u);
  const scopeW = ctx.measureText(scope).width;
  setTracking(ctx, 0);
  const curveInTitle = drawMiniCurve(
    ctx,
    stats,
    { x: left + scopeW + 24 * u, y: top, w: right - (left + scopeW + 24 * u), h: 26 * u },
    u,
    family,
    colors,
  );

  const bodyTop = top + 42 * u;
  const bodyBottom = y + h - inner;
  // Sem espaço no título (16:9), a curva vai para a base do painel.
  const curveBelow = !curveInTitle && stacked;
  const legendBottom = curveBelow ? bodyBottom - 40 * u : bodyBottom;
  if (curveBelow) {
    drawMiniCurve(
      ctx,
      stats,
      { x: left, y: bodyBottom - 26 * u, w: right - left, h: 26 * u },
      u,
      family,
      colors,
    );
  }

  // Contagens (Floating Memory + tipos): blocos de largura variável
  // ("37 Ally"), quebrando linha; o que não couber vira um bloco "+N".
  const countsW = stacked ? right - left : (right - left) * 0.5;
  const maxRows = Math.max(
    1,
    Math.floor(
      (bodyBottom - bodyTop - (stacked ? 100 * u : 0) + TILE_GAP * u) / ((TILE_H + TILE_GAP) * u),
    ),
  );
  const rowsAvail = stacked ? Math.min(3, maxRows) : maxRows;
  const placed = layoutCountTiles(
    ctx,
    stats.counts,
    countsW,
    rowsAvail,
    stats.typesHidden,
    u,
    family,
    display,
  );
  const rows = drawCountTiles(ctx, placed, left, bodyTop, u, family, display, colors);
  const tileH = TILE_H * u;
  const gap = TILE_GAP * u;

  // Elementos: barra empilhada + legenda com contagem e %.
  const ex = stacked ? left : left + countsW + 24 * u;
  const ey = stacked ? bodyTop + rows * (tileH + gap) + 6 * u : bodyTop;
  const ew = right - ex;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `600 ${16 * u}px ${family}`;
  ctx.fillStyle = colors.text;
  ctx.fillText(stats.elementsTitle, ex, ey);
  const barY = ey + 26 * u;
  const barH = 12 * u;
  const totalElements = stats.elements.reduce((s, e) => s + e.count, 0);
  if (totalElements > 0) {
    ctx.save();
    roundRect(ctx, ex, barY, ew, barH, barH / 2);
    ctx.clip();
    let bx = ex;
    for (const element of stats.elements) {
      const segment = (ew * element.count) / totalElements;
      ctx.fillStyle = elementColor(element.id);
      ctx.fillRect(bx, barY, segment, barH);
      bx += segment;
    }
    ctx.restore();
  }
  // Legenda: "● Nome  N · %" por elemento, em colunas se faltar altura; o que
  // não couber vira "+N outros".
  const legendTop = barY + barH + 12 * u;
  const legendRows = Math.max(1, Math.floor((legendBottom - legendTop + 4 * u) / (24 * u)));
  const legendCols = Math.max(1, Math.min(3, Math.ceil(stats.elements.length / legendRows)));
  // Com a legenda ocupando todas as linhas, a sobra do arredondamento vira entrelinha (até
  // 32 px), para o painel não ficar com o dobro de folga embaixo.
  const usedRows = Math.min(legendRows, Math.ceil(stats.elements.length / legendCols));
  const lineH =
    usedRows === legendRows && legendRows > 1
      ? Math.min(32 * u, (legendBottom - legendTop + 4 * u) / legendRows)
      : 24 * u;
  const capacity = legendRows * legendCols;
  const overflow = stats.elements.length > capacity;
  const legend = overflow ? stats.elements.slice(0, capacity - 1) : stats.elements;
  const colW = ew / legendCols;
  const slot = (i: number) => ({
    lx: ex + Math.floor(i / legendRows) * colW,
    ly: legendTop + (i % legendRows) * lineH,
  });
  legend.forEach((element, i) => {
    const { lx, ly } = slot(i);
    ctx.fillStyle = elementColor(element.id);
    ctx.beginPath();
    ctx.arc(lx + 6 * u, ly + 9 * u, 6 * u, 0, Math.PI * 2);
    ctx.fill();
    // Contorno para as cores claras (ex.: Exalted) não sumirem no tema claro.
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = Math.max(1, u);
    ctx.stroke();
    const pct = stats.percent(element.percent);
    const numbers = `${element.count} · ${pct}`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.font = `500 ${15 * u}px ${family}`;
    const numbersW = ctx.measureText(numbers).width;
    const labelMax = colW - 18 * u - numbersW - 18 * u;
    ctx.fillStyle = colors.text;
    const label = fitText(ctx, element.label, labelMax, 15 * u, 600, family, 12 * u);
    ctx.fillText(label, lx + 18 * u, ly);
    const labelW = ctx.measureText(label).width;
    ctx.font = `500 ${15 * u}px ${family}`;
    ctx.fillStyle = colors.muted;
    ctx.fillText(numbers, lx + 18 * u + labelW + 8 * u, ly);
  });
  if (overflow) {
    const { lx, ly } = slot(capacity - 1);
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.font = `500 ${15 * u}px ${family}`;
    ctx.fillStyle = colors.muted;
    ctx.fillText(stats.others(stats.elements.length - legend.length), lx + 18 * u, ly);
  }
}

/** Curva de custo compacta (secundária): mini barras douradas, como no painel do site. */
function drawMiniCurve(
  ctx: CanvasRenderingContext2D,
  stats: ImageStats,
  { x: minX, y: top, w, h }: Box,
  u: number,
  family: string,
  colors: Palette,
): boolean {
  const right = minX + w;
  ctx.font = `500 ${15 * u}px ${family}`;
  const avg = stats.averageLabel;
  const avgW = ctx.measureText(avg).width;
  const slot = 22 * u;
  const startX = right - stats.curve.length * slot;
  if (startX - avgW - 12 * u < minX) return false; // sem espaço aqui
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colors.muted;
  ctx.fillText(avg, startX - 12 * u, top + h * 0.4);
  const max = Math.max(1, ...stats.curve.map((b) => b.count));
  const baseline = top + h * 0.62;
  stats.curve.forEach((b, i) => {
    const bx = startX + i * slot + slot * 0.2;
    const bw = slot * 0.6;
    const bh = b.count === 0 ? 1.5 * u : Math.max(3 * u, (h * 0.62 * b.count) / max);
    ctx.fillStyle = b.count === 0 ? colors.empty : colors.accent;
    roundRect(ctx, bx, baseline - bh, bw, bh, Math.min(2 * u, bh / 2));
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `500 ${10 * u}px ${family}`;
    ctx.fillStyle = colors.muted;
    ctx.fillText(b.label, bx + bw / 2, baseline + 2 * u);
  });
  return true;
}

// ---------- Blocos de contagem ("37 Ally"), compartilhados pelos painéis ----------

const TILE_H = 48;
const TILE_GAP = 8;

interface PlacedTile {
  readonly item: ImageCount;
  readonly x: number;
  readonly row: number;
  readonly width: number;
  readonly numberW: number;
}

/**
 * Blocos de largura variável, quebrando linha dentro de `width`; o que não couber
 * em `maxRows` linhas vira um bloco "+N" (`hidden`).
 */
function layoutCountTiles(
  ctx: CanvasRenderingContext2D,
  items: readonly ImageCount[],
  width: number,
  maxRows: number,
  hidden: (n: number) => string,
  u: number,
  family: string,
  display: string,
): PlacedTile[] {
  const gap = TILE_GAP * u;
  const tilePad = 12 * u;
  const measure = (item: ImageCount) => {
    ctx.font = `700 ${26 * u}px ${display}`;
    const numberW = ctx.measureText(String(item.count)).width;
    ctx.font = `500 ${15 * u}px ${family}`;
    let textW = ctx.measureText(item.label).width;
    if (item.note) {
      ctx.font = `500 ${13 * u}px ${family}`;
      textW = Math.max(textW, ctx.measureText(item.note).width);
    }
    return { numberW, width: Math.min(width, tilePad * 2 + numberW + 8 * u + textW) };
  };
  const tryLayout = (list: readonly ImageCount[]): PlacedTile[] | null => {
    const out: PlacedTile[] = [];
    let cx = 0;
    let row = 0;
    for (const item of list) {
      const m = measure(item);
      if (cx > 0 && cx + m.width > width) {
        cx = 0;
        row += 1;
      }
      if (row >= maxRows) return null;
      out.push({ item, x: cx, row, width: m.width, numberW: m.numberW });
      cx += m.width + gap;
    }
    return out;
  };
  let placed = tryLayout(items);
  for (let keep = items.length - 1; !placed && keep >= 0; keep--) {
    const rest = items.length - keep;
    placed = tryLayout([
      ...items.slice(0, keep),
      { label: hidden(rest), count: rest, note: null, highlight: false },
    ]);
  }
  return placed ?? [];
}

/** Desenha os blocos a partir de (`left`, `top`) e devolve quantas linhas ocupou. */
function drawCountTiles(
  ctx: CanvasRenderingContext2D,
  placed: readonly PlacedTile[],
  left: number,
  top: number,
  u: number,
  family: string,
  display: string,
  colors: Palette,
): number {
  const tileH = TILE_H * u;
  const gap = TILE_GAP * u;
  const tilePad = 12 * u;
  for (const { item, x: px, row, width, numberW } of placed) {
    const tx = left + px;
    const ty = top + row * (tileH + gap);
    roundRect(ctx, tx, ty, width, tileH, 10 * u);
    ctx.fillStyle = item.highlight ? colors.accentSoft : colors.surface2;
    ctx.fill();
    if (item.highlight) {
      ctx.strokeStyle = colors.accentLine;
      ctx.lineWidth = Math.max(1, u);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${26 * u}px ${display}`;
    ctx.fillStyle = item.highlight ? colors.accent : colors.text;
    ctx.fillText(String(item.count), tx + tilePad, ty + tileH / 2 + 1 * u);
    const textX = tx + tilePad + numberW + 8 * u;
    const textMax = tx + width - tilePad - textX;
    ctx.fillStyle = item.highlight ? colors.text : colors.muted;
    if (item.note) {
      ctx.fillText(fitText(ctx, item.label, textMax, 15 * u, 500, family), textX, ty + 17 * u);
      ctx.fillStyle = colors.muted;
      ctx.fillText(fitText(ctx, item.note, textMax, 13 * u, 500, family), textX, ty + 34 * u);
    } else {
      ctx.fillText(
        fitText(ctx, item.label, textMax, 15 * u, 500, family),
        textX,
        ty + tileH / 2 + 1 * u,
      );
    }
  }
  return Math.max(1, (placed.at(-1)?.row ?? 0) + 1);
}

// ---------- Painel de contagens (wantlist: raridade) ----------

const SUMMARY_INNER = 22;
const SUMMARY_TITLE = 42;

/** Altura do painel: título + as linhas de blocos que os itens ocupam (até `maxRows`). */
function summaryHeight(
  ctx: CanvasRenderingContext2D,
  summary: ImageSummary,
  width: number,
  u: number,
  family: string,
  display: string,
  maxRows: number,
): number {
  const inner = SUMMARY_INNER * u;
  const placed = layoutCountTiles(
    ctx,
    summary.items,
    width - 2 * inner,
    maxRows,
    summary.hidden,
    u,
    family,
    display,
  );
  const rows = Math.max(1, (placed.at(-1)?.row ?? 0) + 1);
  return Math.round(2 * inner + SUMMARY_TITLE * u + rows * TILE_H * u + (rows - 1) * TILE_GAP * u);
}

function drawSummary(
  ctx: CanvasRenderingContext2D,
  summary: ImageSummary,
  { x, y, w, h }: Box,
  u: number,
  family: string,
  display: string,
  colors: Palette,
  maxRows: number,
) {
  // Mesmo painel do de estatísticas: superfície, borda e filete dourado no topo.
  roundRect(ctx, x, y, w, h, 16 * u);
  ctx.fillStyle = colors.surface;
  ctx.fill();
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = Math.max(1, u);
  ctx.stroke();
  ctx.fillStyle = colors.accentLine;
  ctx.fillRect(x + 22 * u, y, Math.min(120 * u, w / 3), Math.max(1.5, 2 * u));

  const inner = SUMMARY_INNER * u;
  const left = x + inner;
  const top = y + inner;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${17 * u}px ${display}`;
  setTracking(ctx, 1.2 * u);
  ctx.fillStyle = colors.accent;
  ctx.fillText(summary.title, left, top + 12 * u);
  setTracking(ctx, 0);

  const placed = layoutCountTiles(
    ctx,
    summary.items,
    w - 2 * inner,
    maxRows,
    summary.hidden,
    u,
    family,
    display,
  );
  drawCountTiles(ctx, placed, left, top + SUMMARY_TITLE * u, u, family, display, colors);
}
