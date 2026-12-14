# Archivist

O **Archivist** é um deckbuilder web, rápido e leve, para **Grand Archive TCG**.

**Use em https://archivist.moe/**, sem instalar nada e sem cadastro.

[Read in English](README.md)

> Projeto de fã, sem vínculo oficial com Grand Archive TCG.

## Recursos

- **Montagem de decks** com Main Deck, Material Deck, Sideboard e Maybeboard separados (o
  Maybeboard nunca conta na validação nem nas exportações competitivas).
- **Busca de cartas** com filtros por tipo, elemento, custo, raridade, coleção e mais, a partir da
  [base oficial de cartas](https://api-docs.gatcg.com/) e com as imagens oficiais.
- **Validação do deck** por formato (Standard, Pantheon, Draft…), baseada nas regras oficiais,
  com erros e avisos específicos.
- **Importação e exportação**: texto do Omnidex, texto simples, links e códigos de
  compartilhamento, imagem do deck para redes sociais e backup completo em JSON.
- **Estatísticas**: curva de custo, elementos, tipos, raridade, mão de exemplo e chances de compra.
- **Outras ferramentas**: wantlists, binders (coleção), tierlists, log de torneios, proxies para
  imprimir (Print & Play), contador de dano e preços de referência do TCGplayer.
- **Funciona offline** e pode ser instalado como app. Os dados ficam no seu navegador; uma conta
  opcional (Google ou Discord) sincroniza entre aparelhos.
- Inglês e português do Brasil.

## Rodando localmente

Requisito: [Bun](https://bun.sh/) 1.2 ou superior (Node.js não é necessário).

```bash
bun install   # instala as dependências de todos os workspaces
bun run dev   # servidor em http://localhost:3000 e app em http://localhost:5173
```

Na primeira execução o servidor baixa o catálogo da API oficial (cerca de um minuto); depois ele
fica salvo em `apps/server/data/` e é atualizado a cada 24 h. Todas as configurações são
opcionais; veja [`apps/server/.env.example`](apps/server/.env.example). Contas, formulário de
contato e links curtos precisam de um projeto Supabase próprio
([`docs/ACCOUNTS.md`](docs/ACCOUNTS.md)); sem ele, o app funciona só com dados locais.

### Comandos

| Comando | O que faz |
| --- | --- |
| `bun run dev` | Servidor e app em modo desenvolvimento |
| `bun run start` | Build de produção servido junto com a API numa porta só (http://localhost:3000) |
| `bun run build:static` | Build estático com catálogo e preços embutidos (usado na Vercel) |
| `bun run check` | Type-check, lint, formatação, testes unitários e build; **deve passar antes de qualquer mudança** |
| `bun test` | Testes unitários |
| `bun run e2e` | Testes ponta a ponta no Edge ou Chrome headless (requer `bun run dev` rodando) |

## Estrutura

```
apps/web/              Frontend React + Vite
apps/server/           Servidor Bun + Elysia: mantém e serve o snapshot do catálogo oficial
api/                   Funções da Vercel (contato, contagens de uso, prévia de links curtos)
packages/core/         Domínio puro: cartas, decks, regras, estatísticas, importação/exportação
packages/gatcg-api/    Cliente da API oficial de Grand Archive
packages/prices-api/   Preços do TCGplayer (via TCGCSV) e câmbio
supabase/              Migrações e verificações do banco das contas opcionais
e2e/                   Testes ponta a ponta
docs/                  Documentação técnica
```

## Documentação

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): arquitetura, decisões e convenções
- [`docs/API-INTEGRATION.md`](docs/API-INTEGRATION.md): API oficial, cache e erros
- [`docs/GAME-RULES.md`](docs/GAME-RULES.md) e [`docs/DECK-VALIDATION.md`](docs/DECK-VALIDATION.md):
  regras de construção, fontes e validação
- [`docs/IMPORT-EXPORT.md`](docs/IMPORT-EXPORT.md): formatos Omnidex, texto, JSON e imagem
- [`docs/PRICES.md`](docs/PRICES.md): preços de referência e câmbio
- [`docs/ACCOUNTS.md`](docs/ACCOUNTS.md): contas opcionais e sincronização
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md): como publicar
- [`docs/QUALITY.md`](docs/QUALITY.md): testes, desempenho, acessibilidade e segurança
- [`CHANGELOG.md`](CHANGELOG.md): histórico de versões

Alguns comentários no código citam notas internas de projeto ("spec 09", "Fase 16"); essas notas
não fazem parte do repositório, e os documentos acima descrevem o comportamento resultante.

## Como contribuir

Relatos de bugs e sugestões são bem-vindos pelo [formulário de contato](https://archivist.moe/#/feedback)
ou pelas issues do GitHub. Em mudanças de código, mantenha o `bun run check` passando e inclua
testes para regras, importação/exportação e persistência.

Para reportar uma **falha de segurança**, não abra uma issue pública: veja [`SECURITY.md`](SECURITY.md).

## Licença

Código sob a [licença MIT](LICENSE). Nomes, textos e imagens das cartas de Grand Archive TCG
pertencem aos seus donos e não fazem parte da licença.

## Créditos

Desenvolvimento: maintainer (lead dev; Omnidex). Dados e imagens das cartas da API oficial de Grand
Archive.
