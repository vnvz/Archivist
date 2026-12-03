import { ALLOWED_WORDS, STEMS, WORDS } from './terms';

/**
 * Filtro de palavrões em nomes escolhidos pelo usuário (deck, wantlist,
 * pasta, tag, versão). Puro e sem idioma: cobre sempre inglês e português,
 * porque um nome em uma língua pode ser lido por quem fala a outra. A frase
 * mostrada fica na interface; o resultado nunca expõe o termo encontrado.
 * Abordagem e limitações: docs/DECK-VALIDATION.md §"Nomes".
 *
 * Contra evasão, o texto é normalizado antes da comparação:
 * - NFKC (letras de largura total, ligaduras), minúsculas, sem acentos;
 * - letras parecidas de outros alfabetos (cirílico, grego) → latinas;
 * - leetspeak (0→o, 1→i/l, 3→e, 4→a, 5→s, 7→t, @→a, $→s…);
 * - letras repetidas ("fuuuck") — os termos aceitam repetição de cada letra;
 * - letras separadas ("f.u.c.k", "p u t a") — sequências de letras soltas
 *   viram uma palavra.
 *
 * Contra falsos positivos (o "problema de Scunthorpe"), `WORDS` só bloqueia
 * palavras inteiras; só os poucos termos de `STEMS` são procurados dentro de
 * palavras. Um teste percorre todos os nomes de cartas do catálogo.
 */

export type NameCheckResult =
  { readonly ok: true } | { readonly ok: false; readonly reason: 'offensive' };

/** Campo de nome, para a interface escolher a mensagem. */
export type NameField =
  'deck' | 'wantlist' | 'binder' | 'tierlist' | 'tier' | 'folder' | 'tag' | 'version' | 'player';

/** Nome recusado pelo filtro. Não carrega o termo encontrado. */
export class NameNotAllowedError extends Error {
  readonly reason = 'offensive' as const;
  constructor(readonly field: NameField) {
    super(`The ${field} name contains a word that isn't allowed.`);
    this.name = 'NameNotAllowedError';
  }
}

const CONFUSABLES: Readonly<Record<string, string>> = {
  // cirílico
  а: 'a',
  в: 'b',
  е: 'e',
  ё: 'e',
  к: 'k',
  м: 'm',
  н: 'h',
  о: 'o',
  р: 'p',
  с: 'c',
  т: 't',
  у: 'y',
  х: 'x',
  і: 'i',
  ї: 'i',
  ј: 'j',
  ѕ: 's',
  ԁ: 'd',
  ɡ: 'g',
  һ: 'h',
  ү: 'y',
  // grego
  α: 'a',
  β: 'b',
  ε: 'e',
  η: 'n',
  ι: 'i',
  κ: 'k',
  ν: 'v',
  ο: 'o',
  ρ: 'p',
  τ: 't',
  υ: 'u',
  χ: 'x',
  ϲ: 'c',
  // latinos especiais
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  ð: 'd',
  þ: 'th',
  ł: 'l',
  ı: 'i',
};

/** `1` e `|` são ambíguos (i ou l): geram as duas leituras. */
const LEET: Readonly<Record<string, string>> = {
  '0': 'o',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '8': 'b',
  '9': 'g',
  '@': 'a',
  $: 's',
  '!': 'i',
  '€': 'e',
  '+': 't',
};

/** Termo → expressão que aceita cada letra repetida ("fuck" → f+u+c+k+, "porra" → p+o+r{2,}a+). */
function termPattern(term: string): string {
  return term.replace(/(.)\1*/g, (run, char: string) =>
    run.length === 1 ? `${char}+` : `${char}{${run.length},}`,
  );
}

const WORD_RE = new RegExp(`^(?:${WORDS.map(termPattern).join('|')})$`);
const STEM_RE = new RegExp(STEMS.map(termPattern).join('|'));
const ALLOWED = new Set(ALLOWED_WORDS);

function baseNormalize(text: string): string {
  return (
    text
      .normalize('NFKC')
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      // Fora do ASCII imprimível: letras de outros alfabetos que imitam as latinas.
      .replace(/[^\u0020-\u007E]/g, (char) => CONFUSABLES[char] ?? char)
  );
}

/** Leituras do texto com leetspeak trocado (uma com 1/| → i, outra com 1/| → l). */
function readings(base: string): string[] {
  const leet = base.replace(/[0345789@$!€+]/g, (char) => LEET[char] ?? char);
  const asI = leet.replace(/[1|]/g, 'i');
  const asL = leet.replace(/[1|]/g, 'l');
  return asI === asL ? [asI] : [asI, asL];
}

/** Palavras do texto, mais as sequências de letras soltas unidas ("f u c k" → "fuck"). */
function words(reading: string): string[] {
  const parts = reading.split(/[^a-z]+/).filter(Boolean);
  const result = [...parts];
  let run: string[] = [];
  const flush = () => {
    if (run.length >= 2) result.push(run.join(''));
    run = [];
  };
  for (const part of parts) {
    if (part.length === 1) run.push(part);
    else flush();
  }
  flush();
  return result;
}

export function checkName(text: string): NameCheckResult {
  for (const reading of readings(baseNormalize(text))) {
    const list = words(reading);
    for (const word of list) {
      if (ALLOWED.has(word)) continue;
      if (WORD_RE.test(word) || STEM_RE.test(word)) return { ok: false, reason: 'offensive' };
    }
    // Termos de STEMS escondidos com separadores dentro da palavra ("fu.ck", "ca ralho").
    const joined = reading.replace(/[^a-z]+/g, '');
    if (!ALLOWED.has(joined) && STEM_RE.test(joined)) return { ok: false, reason: 'offensive' };
  }
  return { ok: true };
}

/** Lança `NameNotAllowedError` se o nome não passar no filtro. */
export function assertNameAllowed(text: string, field: NameField): void {
  if (!checkName(text).ok) throw new NameNotAllowedError(field);
}
