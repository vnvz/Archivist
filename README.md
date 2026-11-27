# Archivist

**Archivist** (antes "Grand Archive Deckbuilder"; novo nome em 2026-11-18) é um deckbuilder web,
rápido e leve, para **Grand Archive TCG**: criar, editar, validar, importar,
exportar e compartilhar decklists. Os dados de cartas vêm da
[API oficial](https://api-docs.gatcg.com/).

**No ar:** https://archivist-ga.vercel.app/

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
| `bun run start` | Build de produção + servidor entregando o site e a API num só serviço (http://localhost:3000) — ver [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |
| `bun run build:static` | Build para hospedagem estática (Vercel): frontend + catálogo sincronizado em `apps/web/dist/catalog/` |
| `bun run preview:static` | Serve `apps/web/dist` com as reescritas e cabeçalhos do `vercel.json` (http://localhost:3000) |
| `bun run brand:assets` | Regera `og.png` (prévia do link), `apple-touch-icon.png` e os ícones do app instalável (`icon-*.png`) em `apps/web/public/` a partir de `apps/web/scripts/brand-assets.html` (usa o Edge/Chrome dos e2e) |
| `bun run start:server` | Inicia só a API, sem recarga automática |
| `bun run build` | Type-check + build de produção do frontend (`apps/web/dist`) |
| `bun run preview` | Serve o build de produção localmente |
| `bun test` | Executa todos os testes (Bun Test) |
| `bun run typecheck` | Type-check de todos os workspaces |
| `bun run lint` | ESLint |
| `bun run format` / `format:check` | Prettier (aplicar / verificar) |
| `bun run check` | Tudo acima em sequência — **deve passar antes de concluir uma tarefa** |
| `bun run e2e` | Testes ponta a ponta em navegador headless (catálogo, decks, importação, exportação, estatísticas, organização, acessibilidade, idiomas, conforto de uso, wantlist, arrastar e soltar, conta e app instalável). Requer `bun run dev` (ou `bun run start` com `E2E_BASE_URL=http://localhost:3000/`) e Edge ou Chrome instalado (`E2E_BROWSER_PATH` para outro caminho) |
| `bun run e2e:pwa` | App instalável e offline; só contra um build de produção (ver [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) §1.1) |
| `bun run e2e:responsive` | Sem rolagem horizontal em celular, tablet e desktop |
| `bun run perf` | Mede o carregamento (primeira visita e retorno, desktop e celular) |

## Estrutura

```
apps/web/            Frontend React + Vite
apps/server/         Servidor Bun + Elysia (catálogo da API oficial, REST)
packages/core/       Domínio puro: cartas, decks, zonas, catálogo, contratos de import/export
packages/gatcg-api/  Cliente da API oficial (HTTP, validação e mapeamento)
supabase/            Migrações do banco das contas (Supabase)
e2e/                 Testes ponta a ponta (navegador headless)
docs/                Documentação técnica
```

Detalhes em [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Documentação

- [`CLAUDE.md`](CLAUDE.md) — instruções para agentes de desenvolvimento
- [`ROADMAP.md`](ROADMAP.md) — fases e status
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — arquitetura, decisões e convenções
- [`docs/API-INTEGRATION.md`](docs/API-INTEGRATION.md) — API oficial: endpoints, modelos, cache, erros
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) — como publicar (Vercel, um serviço ou frontend + API separados)
- [`docs/ACCOUNTS.md`](docs/ACCOUNTS.md) — contas opcionais (Google/Discord) e sincronização: funcionamento e configuração
- [`docs/QUALITY.md`](docs/QUALITY.md) — testes, medições de carregamento, acessibilidade, segurança e navegadores
- [`docs/GAME-RULES.md`](docs/GAME-RULES.md) — regras de construção, fontes e dúvidas
- [`docs/DECK-VALIDATION.md`](docs/DECK-VALIDATION.md) — design da validação
- [`docs/IMPORT-EXPORT.md`](docs/IMPORT-EXPORT.md) — formatos (Omnidex, texto, JSON, imagem; wantlists em §5)

## Licença

Código sob a licença [MIT](LICENSE). Nomes, textos e imagens das cartas de Grand Archive TCG
pertencem aos seus donos e não fazem parte da licença. Para reportar uma falha de segurança, veja
[`SECURITY.md`](SECURITY.md).

## Créditos

Desenvolvimento: maintainer (lead dev; Omnidex). O Archivist é um projeto de fã, sem vínculo oficial
com Grand Archive TCG.
