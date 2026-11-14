# Publicação

> Estado (2026-11-14): o app está pronto para ser publicado, mas **a hospedagem ainda não foi
> escolhida**. Este guia descreve as opções suportadas sem depender de um provedor específico.
> Quando houver uma URL própria, o compartilhamento por link (Fase 7) pode ser implementado.

## 1. O que precisa rodar

| Parte | O que é | Precisa de servidor? |
| --- | --- | --- |
| Frontend (`apps/web/dist`) | HTML, JS e CSS estáticos gerados por `bun run build` | Não: qualquer hospedagem de arquivos estáticos |
| Servidor (`apps/server`) | Processo Bun que sincroniza o catálogo com a API oficial a cada 24 h e o entrega em `GET /api/catalog` | Sim: processo contínuo com disco gravável (para o snapshot) |

Os decks do usuário ficam **só no navegador** (IndexedDB). O servidor não guarda dados de usuário,
não tem login e não precisa de banco de dados. A API oficial não exige chave, então não há segredos.

## 2. Opção A — um único serviço (recomendada para começar)

O servidor também entrega o frontend. Um processo, uma URL, sem CORS.

```bash
bun install
bun run start        # = bun run build + servidor com WEB_DIST_PATH=../web/dist
```

Equivale a, dentro de `apps/server`: `WEB_DIST_PATH=../web/dist bun src/index.ts`.

Requisitos do provedor: rodar Bun ≥ 1.2 (ou um contêiner com Bun), uma porta HTTP (`PORT`) e um
disco que preserve `CATALOG_SNAPSHOT_PATH` entre reinicializações — sem disco persistente o app
funciona, mas cada reinício refaz a sincronização (~50 s, com o catálogo indisponível nesse tempo).
HTTPS fica a cargo do provedor ou de um proxy reverso.

## 3. Opção B — frontend estático + API separada

1. Publique a API (servidor sem `WEB_DIST_PATH`) em, por exemplo, `https://api.exemplo.com`, com
   `CORS_ORIGIN=https://deck.exemplo.com`.
2. Gere o frontend apontando para ela e publique `apps/web/dist` em qualquer hospedagem estática:

   ```bash
   VITE_SERVER_URL=https://api.exemplo.com bun run build
   ```

Na hospedagem estática, configure os mesmos cabeçalhos da opção A (seção 4): a CSP precisa
incluir a origem da API em `connect-src`. O app usa rotas por hash (`#/decks`), então não é preciso
regra de reescrita de URLs.

## 4. Segurança e cache (opção A, aplicados pelo servidor)

| Cabeçalho | Valor |
| --- | --- |
| `Content-Security-Policy` (HTML) | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://api.gatcg.com; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` |
| `X-Content-Type-Options` | `nosniff` (todas as respostas) |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-Frame-Options` | `DENY` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` |
| `Cache-Control` | `index.html`: `no-cache`; `/assets/*` (nomes com hash): `public, max-age=31536000, immutable`; demais: 1 h; `/api/catalog`: `no-cache` + `ETag` (304 quando não mudou) |

`style-src 'unsafe-inline'` é necessário porque o React aplica estilos pelo atributo `style`
(barras de estatísticas, proporção da prévia da imagem); scripts continuam restritos à origem.
Todos os testes ponta a ponta passam com essa política (`E2E_BASE_URL=http://localhost:3000/`).

Arquivos de texto são comprimidos com gzip; o catálogo é pré-comprimido pelo servidor.

## 5. Variáveis de ambiente (`apps/server/.env.example`)

| Variável | Padrão | Uso |
| --- | --- | --- |
| `PORT` | `3000` | Porta HTTP |
| `CATALOG_REFRESH_HOURS` | `24` | Intervalo entre sincronizações com a API oficial |
| `CATALOG_SNAPSHOT_PATH` | `./data/catalog-snapshot.json` | Onde o catálogo é salvo |
| `CATALOG_SYNC_CONCURRENCY` | `4` | Requisições simultâneas à API oficial na sincronização |
| `WEB_DIST_PATH` | vazio | Pasta do build do frontend (opção A); vazio = só API |
| `CORS_ORIGIN` | vazio | Origem do frontend em outro domínio (opção B); vazio = sem CORS |
| `VITE_SERVER_URL` (build do web) | vazio | URL da API quando ela está em outro domínio (opção B) |

## 6. Checklist antes de publicar

- [ ] `bun run check` passa.
- [ ] `bun run start` e, em outro terminal, `E2E_BASE_URL=http://localhost:3000/ bun run e2e`
      (todos os testes contra o build de produção).
- [ ] Testar no navegador do celular e, se possível, em Firefox e Safari (só o Edge foi testado).
- [ ] Definir a URL final e, então, o compartilhamento por link.
- [ ] Monitorar `GET /api/health` (estado do catálogo e último erro de sincronização).
