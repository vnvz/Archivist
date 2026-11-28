# 08 — Testar o deck em simuladores online

Status: **no backlog** (decisão do usuário, 2026-11-27). Especificado, não implementado; não
implementar sem novo pedido.

## 1. Objetivo

No deck (editor e deck compartilhado), um botão **"Testar em simulador"** que leva o deck para um
dos simuladores online de Grand Archive com o mínimo de passos. O usuário escolhe o simulador numa
lista; o Archivist entrega o deck no formato que aquele simulador aceita e abre o site.

## 2. Simuladores encontrados (pesquisa de 2026-11-27)

Fatos tirados das páginas públicas de cada um. **Nenhum documenta uma URL que abra já com o deck
carregado**, e nenhum documenta o formato exato do texto colado. Tudo marcado "a verificar" precisa
ser testado na prática antes de entrar no app (§6).

| Simulador | URL | Como recebe o deck (documentado) | Modos | A verificar |
| --- | --- | --- | --- | --- |
| Clarent | `https://www.clarent.net/` | **Link de deck** de DungeonGUI, Shout At Your Decks, sleeved.gg e TCGArchitect; ou **lista colada** ("e.g. from fractalofin.site") | Online (fila, partida privada), hotseat, goldfish, contra bot; Bo1 | Formato da lista; se aceita o texto do Omnidex |
| Grand Archive Simulator | `https://www.grandarchivewebsim.com/` | Cada jogador "importa uma decklist" no lobby; changelog de 2026-10-26 cita links de jogador do fractalofin.site | Online (código/convite), hotseat; sem conta | Formato da lista; links aceitos |
| DungeonGUI.de | `https://play.dungeongui.de/` | Botão "Import Deck"; escolhe deck e cria/entra numa sala | Online por sala | Formato e origem do import; se exige conta |
| Untap.in | `https://untap.in/play/grand-archive` | **Lista em texto** ou **link do Shout At Your Decks** | Goldfish, online | Formato do texto; se exige conta |
| Felt Table | `https://www.felttable.com/` | Não documentado | Contra IA | Tudo |

Fora do escopo desta entrega (programas instalados, não sites): Cockatrice, Tabletop Simulator e o
"Grand Archive TCG Sandbox" (vídeo de 2026 o apresenta como download gratuito; não verifiquei quem o
mantém).

Consequência: a integração tem **três níveis**, do que funciona sem ninguém além de nós ao que
depende dos autores dos simuladores.

## 3. Níveis de integração

### Nível A — Copiar e abrir (funciona hoje, sem parceria)

Um clique: o Archivist **copia o deck** para a área de transferência no formato que o simulador
aceita e **abre o simulador numa nova aba**, com uma instrução curta de onde colar ("Em Clarent:
cole em *Paste deck list*"). É o nível mínimo para qualquer simulador entrar na lista.

### Nível B — Link de deck legível por simuladores (depende dos autores)

Clarent e Untap já importam decks **a partir de links** de outros deckbuilders. Para o Archivist
entrar nessa lista, os simuladores precisam conseguir **ler o deck pela URL**. O link atual
(`#/share/<código>`) não serve: o fragmento não chega ao servidor. O link curto `/s/<id>` (spec 03,
já no ar) serve, com um formato legível por máquina:

- `GET /s/<id>/deck.txt` → `text/plain; charset=utf-8`, texto no formato Omnidex
  (`omnidex-text-export.ts`, as mesmas zonas e regras da exportação Omnidex);
- `GET /s/<id>/deck.json` → JSON estável e versionado (§4.3);
- ambos com `Access-Control-Allow-Origin: *`, `X-Robots-Tag: noindex`, cache igual ao da página
  `/s/:id`, 404 para id inexistente;
- implementados na mesma função de `api/share-page.ts` / `apps/server/src/share/handler.ts`,
  lendo `get_shared_link` (nenhuma permissão nova no banco).

Com isso, basta colar `https://archivist-ga.vercel.app/s/<id>` no simulador, **se** o autor dele
acrescentar o Archivist à lista de sites aceitos. O Archivist publica uma página curta para
desenvolvedores (`docs/PUBLIC-DECK-API.md` no repositório, e o conteúdo equivalente numa página do
site, ex. `/developers.html`) e o usuário entra em contato com os autores (§9).

No app, quando o simulador escolhido aceitar links do Archivist (campo `acceptsArchivistLink` no
registro, §4.1), o botão passa a copiar o **link curto** em vez do texto. Isso exige conta (link
curto exige login); sem conta, cai no Nível A.

### Nível C — Abrir com o deck carregado (depende dos autores)

Só se um simulador oferecer um parâmetro de URL documentado (ex. `?deck=<url>`). Hoje nenhum
oferece. O registro já prevê o campo (`deepLink`), vazio até existir um caso real e testado.

## 4. Domínio (`packages/core/src/interchange/`)

### 4.1 `simulators.ts` — registro estático

```ts
export interface SimulatorInfo {
  readonly id: string;                 // 'clarent', 'ga-websim', 'dungeongui', 'untap', ...
  readonly name: string;               // nome próprio, não traduzido
  readonly url: string;                // página onde o usuário importa o deck
  readonly modes: readonly ('online' | 'hotseat' | 'solo' | 'bot')[];
  readonly payload: 'omnidex-text';    // formato do Nível A (ampliar só com formato verificado)
  readonly acceptsArchivistLink: boolean; // Nível B confirmado pelo autor e testado
  readonly deepLink: ((deckUrl: string) => string) | null; // Nível C
  readonly pasteHint: SimulatorHint;   // chave de i18n com onde colar
  readonly mobileFriendly: boolean | null; // null = não avaliado
  readonly verifiedAt: string;         // data do último teste manual (YYYY-MM-DD)
}
export const SIMULATORS: readonly SimulatorInfo[];
```

- **Regra de entrada:** um simulador só entra em `SIMULATORS` depois do teste da §6, com
  `verifiedAt` preenchido. Os que não passarem ficam documentados em `IMPORT-EXPORT.md` como
  "testado, incompatível em <data>", com o motivo.
- Nomes e URLs são dados públicos; não usar logotipos dos simuladores sem permissão (só texto).

### 4.2 `simulatorPayload(deck, getCard, simulator)`

Devolve `{ text, warnings }`. Para `omnidex-text`, reutiliza o exportador existente, sem duplicar
lógica. Avisos: Maybeboard e Tokens não vão (regra das exportações competitivas); deck com erros de
validação (vai assim mesmo, com aviso); cartas fora do catálogo.

### 4.3 `deck-public-json.ts` (Nível B)

```json
{
  "schema": "archivist-deck/1",
  "name": "…",
  "format": "standard",
  "champion": "…",
  "updatedAt": "…",
  "zones": {
    "material": [{ "quantity": 1, "name": "…", "cardId": "…", "editionId": "…" }],
    "main": [],
    "sideboard": []
  },
  "source": "https://archivist-ga.vercel.app/s/<id>"
}
```

Gerado a partir do código GADB1 guardado no link (`decodeDeckCode`) e do catálogo do servidor.
Maybeboard e Tokens fora. `cardId`/`editionId` são os ids oficiais da API (estáveis para quem
integra). Documentar em `docs/PUBLIC-DECK-API.md`, com promessa explícita de compatibilidade
dentro do `schema` 1.

## 5. Interface (`apps/web/src/features/simulators/`)

- **Onde:** botão "Testar em simulador" no menu do deck (editor, também no modo Visualizar) e no
  deck compartilhado. No celular, dentro do menu do deck.
- **Diálogo:** lista dos simuladores de `SIMULATORS` com nome, modos (chips: Online, Hotseat,
  Solo, Contra IA), aviso "pode não funcionar bem no celular" quando `mobileFriendly === false`, e
  o botão **Copiar e abrir**.
- **Ao clicar** (tudo no mesmo gesto do usuário, para o navegador não bloquear):
  1. `window.open(url, '_blank', 'noopener,noreferrer')`;
  2. `navigator.clipboard.writeText(text)`;
  3. mensagem de sucesso com a instrução de onde colar.
  Se a área de transferência falhar (permissão, navegador antigo): mostrar o texto num campo
  somente leitura, já selecionado, com "Copiar" manual. Nunca falhar em silêncio.
- **Avisos** da §4.2 aparecem no diálogo antes do clique.
- Lembrar o último simulador usado (preferência do navegador, chave
  `ga-deckbuilder:last-simulator`, protegida contra falha do armazenamento) e colocá-lo primeiro.
- Rodapé do diálogo: "Simuladores feitos por fãs, sem ligação com o Archivist ou com a Weebs of the
  Shore". Links externos com `rel="noopener noreferrer"`.
- Sem rastreamento de cliques e sem parâmetros de referência na URL.
- Textos em `en`/`pt-BR`; diálogo acessível (foco, `Esc`, `aria-live` na confirmação).

## 6. Verificação obrigatória antes de listar um simulador

Para cada simulador da §2, com a decklist real da fixture (`silvie-slime.standard.txt`) exportada
pelo Archivist:

1. Colar o texto Omnidex no import do simulador. Registrar: aceitou? reconheceu todas as cartas,
   quantidades e zonas (Material, Main, Sideboard)? Precisou de conta?
2. Se não aceitar o texto Omnidex, registrar o formato que ele aceita (com exemplo real) e decidir
   com o usuário se vale um novo `payload`.
3. Abrir o simulador num celular e anotar `mobileFriendly`.
4. Registrar tudo em `IMPORT-EXPORT.md` (nova §5 "Simuladores"), com data.

Só depois disso o simulador entra no registro. Repetir o teste a cada mudança no exportador Omnidex.

## 7. Testes

- `simulators.test.ts`: todo item tem `verifiedAt` válido, URL `https://`, `id` único; nenhum
  `deepLink` sem caso documentado.
- `simulatorPayload`: igual à exportação Omnidex do mesmo deck; avisos de Maybeboard/Tokens,
  validação e carta desconhecida.
- `deck-public-json`: ida a partir de um código GADB1 real; zonas excluídas; esquema estável
  (snapshot do JSON).
- Função `/s/<id>/deck.txt` e `.json`: id válido, inexistente, inválido; cabeçalhos CORS e
  `noindex`; erro do Supabase → 503.
- e2e `e2e/simulators.e2e.mjs`: abrir o diálogo, "Copiar e abrir" (com área de transferência
  simulada e `window.open` interceptado), fallback manual quando a área de transferência falha;
  celular e desktop; axe nos três temas.

## 8. Documentação e versão

`IMPORT-EXPORT.md` (§5 Simuladores e endpoints do Nível B), `docs/PUBLIC-DECK-API.md` (novo),
`ARCHITECTURE.md`, `ROADMAP.md` (fase nova), `CHANGELOG.md` e versão (`y`). Nível B pode sair numa
entrega separada do Nível A.

## 9. Ordem de implementação

1. Verificação da §6 para cada simulador; tabela em `IMPORT-EXPORT.md`.
2. `simulators.ts` + `simulatorPayload` com testes.
3. Diálogo e botão (Nível A), e2e.
4. Endpoints `deck.txt`/`deck.json` + `PUBLIC-DECK-API.md` (Nível B).
5. Contato com os autores (pelo usuário); marcar `acceptsArchivistLink` só após teste real.

## 10. Dúvidas em aberto

1. Quais simuladores entram na primeira versão? Proposta: todos os que passarem na §6.
2. O usuário quer contatar os autores (Clarent, Untap, Grand Archive Simulator, DungeonGUI) para o
   Nível B? Sem isso, os endpoints da §3 ficam úteis só para quem descobrir a documentação.
3. Expor `deck.json` publicamente é aceitável? Ele só existe para links que o próprio usuário criou
   e não lista nada, mas torna o conteúdo do link legível por qualquer programa.
