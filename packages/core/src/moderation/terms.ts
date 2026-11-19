/**
 * Termos bloqueados em nomes escolhidos pelo usuário (docs/DECK-VALIDATION.md
 * §"Nomes"). Lista própria e enxuta, selecionada a partir da "List of Dirty,
 * Naughty, Obscene, and Otherwise Bad Words" (LDNOOBW, CC-BY-4.0,
 * https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words,
 * pacote npm `naughty-words` 1.2.0, listas `en` e `pt`), com acréscimos de
 * insultos e abreviações comuns no Brasil.
 *
 * Critérios da seleção:
 * - entram palavrões, termos sexuais explícitos e insultos/ofensas a grupos;
 * - NÃO entram termos de identidade (ex.: gay, lésbica, bissexual, trans),
 *   nem palavras comuns com sentido vulgar só em gíria (ex.: burro, inferno,
 *   piranha, veado, comer, pau, saco, mama, pinto, rola; ou nomes
 *   próprios e palavras de outras línguas, como xana, cum), que bloqueariam nomes
 *   legítimos;
 * - tudo em minúsculas, sem acento (a comparação normaliza o texto antes).
 *
 * Para estender: acrescente o termo em `WORDS` (comparado com palavras
 * inteiras) ou, só se ele nunca aparecer dentro de palavras legítimas, em
 * `STEMS` (procurado também dentro de palavras). Rode `bun test`: o teste
 * percorre os nomes de todas as cartas do catálogo e falha se algum for
 * bloqueado.
 */

/** Comparados com cada palavra inteira do nome (após a normalização). */
export const WORDS: readonly string[] = [
  // inglês: palavrões
  'fuck',
  'fucks',
  'fucked',
  'fucker',
  'fuckers',
  'fucking',
  'fuckin',
  'shit',
  'shits',
  'shitty',
  'shithead',
  'bullshit',
  'horseshit',
  'dipshit',
  'bitch',
  'bitches',
  'bitchy',
  'cunt',
  'cunts',
  'asshole',
  'assholes',
  'arsehole',
  'dick',
  'dicks',
  'dickhead',
  'cock',
  'cocks',
  'cocksucker',
  'pussy',
  'pussies',
  'twat',
  'wank',
  'wanker',
  'bastard',
  'bastards',
  'bollocks',
  'whore',
  'whores',
  'slut',
  'sluts',
  'jizz',
  'cumshot',
  'dildo',
  'blowjob',
  'handjob',
  'porn',
  'porno',
  'rape',
  'raped',
  'rapist',
  'pedophile',
  'paedophile',
  // inglês: ofensas a grupos
  'nigger',
  'niggers',
  'nigga',
  'niggas',
  'faggot',
  'faggots',
  'fag',
  'fags',
  'kike',
  'kikes',
  'spic',
  'spics',
  'chink',
  'chinks',
  'gook',
  'gooks',
  'wetback',
  'raghead',
  'towelhead',
  'beaner',
  'retard',
  'retards',
  'retarded',
  'tranny',
  'coon',
  'coons',
  // português: palavrões
  'porra',
  'caralho',
  'caralhos',
  'merda',
  'merdas',
  'bosta',
  'foda',
  'fodas',
  'foder',
  'fodase',
  'fodido',
  'fodida',
  'fudido',
  'fudida',
  'puta',
  'putas',
  'putaria',
  'buceta',
  'bucetas',
  'boceta',
  'xoxota',
  'xota',
  'chochota',
  'cu',
  'cuzao',
  'cuzinho',
  'arrombado',
  'arrombada',
  'punheta',
  'punheteiro',
  'piroca',
  'corno',
  'cornos',
  'vadia',
  'vadias',
  'vagabunda',
  'escroto',
  'escrota',
  'babaca',
  'otario',
  'otaria',
  'esporra',
  'estupro',
  'estuprador',
  'pedofilo',
  // português: abreviações
  'fdp',
  'pqp',
  'vsf',
  'vtnc',
  'tnc',
  'krl',
  'crl',
  // português: ofensas a grupos
  'viado',
  'viadinho',
  'bicha',
  'bichona',
  'traveco',
  'retardado',
  'retardada',
  'paneleiro',
];

/**
 * Procurados também dentro de palavras (ex.: "motherfucker", "fuckface"),
 * inclusive com espaços ou pontos entre as letras. Só termos que não
 * aparecem dentro de palavras legítimas em inglês ou português.
 */
export const STEMS: readonly string[] = [
  'fuck',
  'nigger',
  'nigga',
  'faggot',
  'caralh',
  'buceta',
  'punhet',
  'cuzao',
];

/**
 * Palavras legítimas que contêm um termo de `STEMS` e não devem ser
 * bloqueadas. Comparadas com a palavra normalizada inteira.
 */
export const ALLOWED_WORDS: readonly string[] = [];
