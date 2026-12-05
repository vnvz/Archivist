/**
 * Set do GA (`edition.set.prefix`) → grupos do TCGplayer (categoria 74 no
 * TCGCSV). Conferida com respostas reais em 2026-11-23 (docs/PRICES.md §3):
 *
 * - array vazio = confirmado que o set não existe no TCGplayer;
 * - prefixo ausente = set novo do GA: o build tenta inferir o grupo
 *   (`infer.ts`) e avisa no log com a linha pronta para copiar aqui; sem
 *   inferência, vai para o relatório como não mapeado;
 * - grupos que nenhum prefixo usa também vão para o relatório (set novo do
 *   TCGplayer, ou os Re:Collection Lite, que o GA não separa).
 *
 * 1ª edição e unlimited ficam no mesmo grupo do TCGplayer; o casamento usa o
 * produto marcado `(… 1E)` quando existe (ALC 1st) e, senão, o mesmo produto
 * da edição unlimited.
 */
export const GA_SET_TO_TCGPLAYER_GROUPS: Readonly<Record<string, readonly number[]>> = {
  'DOA 1st': [23123],
  'DOA Alter': [23128],
  DOAp: [23131],
  DOASD: [23124],
  FTC: [23212],
  FTCA: [],
  ALC: [23338],
  'ALC 1st': [23338],
  'ALC Alter': [23996],
  ALCSD: [23340],
  MRC: [23456],
  'MRC 1st': [23456],
  'MRC Alter': [24295],
  AMB: [23545],
  'AMB 1st': [23545],
  'AMB Alter': [24605],
  AMBSD: [23544],
  AMBDP: [24074],
  HVN: [24070],
  'HVN 1st': [24070],
  DTR: [24366],
  'DTR 1st': [24366],
  'DTR Alter': [24867],
  DTRSD: [24367],
  PTM: [24457],
  'PTM 1st': [24457],
  PTMEVP: [24538],
  PTMLGS: [],
  RDO: [24590],
  'RDO 1st': [24590],
  RDOEVP: [24662],
  // "Radiant Origins: Pantheon" (abreviação RDOPD no TCGplayer) reúne o set
  // Pantheon (RDOP) e os Pantheon Decks (RDOPD) do GA: 307 de 308 casam.
  RDOP: [24594],
  RDOPD: [24594],
  RDOA: [],
  PRD: [24713],
  'PRD 1st': [24713],
  PRDP: [24839],
  PRDSD: [24714],
  PRDG: [24840],
  PRDDP: [24838],
  PRDEVP: [24841],
  // .asphodel/cantabile (lançamento em 2026-12-11), conferido no TCGCSV em 2026-12-05.
  CBL: [24904],
  'CBL 1st': [24904],
  // "CBLPD" no TCGplayer: como em RDOPD, um grupo para o set Pantheon e os Pantheon Decks.
  CBLP: [24907],
  'PD-SKY': [24907],
  'PD-HMO': [24907],
  'ReC-SLM': [23486],
  'ReC-SHD': [23485],
  'ReC-HVF': [24075],
  'ReC-IDY': [24076],
  'ReC-BRV': [24458],
  'ReC-AUR': [24591],
  'ReC-SKY': [24905],
  'ReC-MST': [24906],
  // Event Packs: o GA tem um set; o TCGplayer, um grupo por coleção.
  EVP: [23125, 23436, 23784, 24252],
  // Promos de todos os anos ficam num grupo só: o nome desempata os números repetidos.
  P22: [23133],
  P23: [23133],
  P24: [23133],
  P25: [23133],
  P26: [23133],
  KSP: [23132],
  // O TCGplayer numera estas promos de outro jeito (118, 119): nenhuma casa hoje.
  GSC: [23126],
  PRXY: [23532],
  SLC: [23511],
  SP1: [23216],
  SP2: [23562],
  SP3: [24370],
  SP4: [24744],
  PP1: [24953],
  DEMO22: [23130],
  DEMO23: [23238],
};
