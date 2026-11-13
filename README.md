# Grand Archive TCG Deckbuilder

Deckbuilder web, rápido e leve, para **Grand Archive TCG**: criar, editar, validar, importar,
exportar e compartilhar decklists. Os dados de cartas vêm da
[API oficial](https://api-docs.gatcg.com/).

> Projeto em desenvolvimento — fase atual e próximos passos em [`ROADMAP.md`](ROADMAP.md).
> Projeto de fã, não afiliado oficialmente a Grand Archive.

## Requisitos

- [Bun](https://bun.sh/) **1.2 ou superior** (runtime, gerenciador de pacotes e testes).
  Node.js não é necessário.

## Primeiros passos

```bash
bun install        # instala dependências de todos os workspaces
bun run dev        # inicia o servidor (http://localhost:3000) e o frontend (http://localhost:5173)
```

Na primeira execução o servidor baixa o catálogo da API oficial (~50 s); depois ele fica salvo
em `apps/server/data/` e é atualizado a cada 24 h. Configurações opcionais em
`apps/server/.env.example`.

## Comandos

| Comando | O que faz |
| --- | --- |
| `bun run dev` | Inicia servidor e frontend em modo desenvolvimento |
| `bun run dev:web` / `dev:server` | Inicia só o frontend / só o servidor |
| `bun run start:server` | Inicia o servidor sem recarga automática |
| `bun run build` | Type-check + build de produção do frontend (`apps/web/dist`) |
| `bun run preview` | Serve o build de produção localmente |
| `bun test` | Executa todos os testes (Bun Test) |
| `bun run typecheck` | Type-check de todos os workspaces |
| `bun run lint` | ESLint |
| `bun run format` / `format:check` | Prettier (aplicar / verificar) |
| `bun run check` | Tudo acima em sequência — **deve passar antes de concluir uma tarefa** |
| `bun run e2e` | Testes ponta a ponta em navegador headless (catálogo, decks e importação). Requer `bun run dev` em execução e Edge ou Chrome instalado (`E2E_BROWSER_PATH` para outro caminho) |

## Estrutura

```
apps/web/            Frontend React + Vite
apps/server/         Servidor Bun + Elysia (catálogo da API oficial, REST)
packages/core/       Domínio puro: cartas, decks, zonas, catálogo, contratos de import/export
packages/gatcg-api/  Cliente da API oficial (HTTP, validação e mapeamento)
e2e/                 Testes ponta a ponta (navegador headless)
docs/                Documentação técnica
```

Detalhes em [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Documentação

- [`CLAUDE.md`](CLAUDE.md) — instruções para agentes de desenvolvimento
- [`ROADMAP.md`](ROADMAP.md) — fases e status
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — arquitetura, decisões e convenções
- [`docs/API-INTEGRATION.md`](docs/API-INTEGRATION.md) — API oficial: endpoints, modelos, cache, erros
- [`docs/GAME-RULES.md`](docs/GAME-RULES.md) — regras de construção, fontes e dúvidas
- [`docs/DECK-VALIDATION.md`](docs/DECK-VALIDATION.md) — design da validação
- [`docs/IMPORT-EXPORT.md`](docs/IMPORT-EXPORT.md) — formatos (Omnidex, texto, JSON, imagem)
