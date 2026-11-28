# 03 — Links curtos com prévia e código para embutir

Status: **implementado** em 2026-11-24, versão 0.10.0 (Fase 22 do `ROADMAP.md`;
`docs/ARCHITECTURE.md` §5.23), **links conferidos nas redes sociais pelo usuário em 2026-11-27** (falta só conferir as
políticas no banco com dois usuários). Dúvidas do §11 respondidas pelo usuário em
2026-11-24: (1) foto do momento com "Atualizar"; (2) limite de 200 links por conta; (3) sem
`<iframe>`; links de tierlist também ficaram de fora. Diferenças: "Meus links" oferece copiar, abrir o
deck e revogar ("Atualizar" fica no deck, que gera a imagem); a página só existe na Vercel (não na
opção de servidor único). Exclusão das imagens: pela API do Storage, conforme a documentação do
Supabase (`ACCOUNTS.md` §8).

## 1. Problema

O link de compartilhamento atual é `https://archivist-ga.vercel.app/#/share/<código>`
(`IMPORT-EXPORT.md` §3.1). O deck vai no **fragmento** (`#…`), que o navegador nunca envia ao
servidor. Por isso, Discord, WhatsApp, Telegram e X sempre mostram a prévia genérica do site
(`index.html`, verificado em 2026-11-24: `og:title` "Archivist — Grand Archive TCG deckbuilder",
`og:image` `/og.png` 1200×630). Não há como mostrar o nome do deck, o Champion ou a imagem da lista.

## 2. Objetivo

1. **Link curto com prévia**: `https://archivist-ga.vercel.app/s/<id>`, cuja prévia mostra o nome
   do deck, um resumo (Champion, formato, contagens) e a **imagem da decklist**.
2. **Código para embutir**: trecho pronto (HTML, Markdown, BBCode) com a imagem e o link, para
   fóruns, blogs e Notion. Um `<iframe>` interativo fica como etapa opcional posterior (§7).

Decisões do usuário (2026-11-24): contas já estão no ar (ver `README.md` desta pasta); **sem banco
de decks públicos**. Logo, links são **não listados**: sem página de descoberta, sem busca, sem
indexação. O link atual (`#/share/…`, sem conta) continua existindo, inalterado.

## 3. Decisões técnicas propostas

| Tema | Proposta | Motivo |
| --- | --- | --- |
| Quem cria | Só com conta | Dono para revogar/atualizar; limite contra abuso |
| Onde fica | Supabase: tabela `shared_links` + bucket de Storage `share-previews` | Já é o backend; sem infraestrutura nova |
| Imagem da prévia | Gerada **no navegador** com o `renderDeckImage` existente, num preset 1200×630, e enviada ao Storage | Evita renderizar imagem no servidor (Satori/resvg seriam dependências novas) |
| Página da prévia | Função da Vercel `api/share-page.ts`, reescrita `/s/:id` | Mesmo padrão de `api/feedback.ts` |
| Conteúdo | **Foto** do deck no momento da criação; botão "Atualizar link" | Previsível; quem recebeu vê o que foi compartilhado |
| Leitura pública | RPC `security definer` `get_shared_link(id)` | Sem `select` público na tabela: impede listar todos os links |

## 4. Banco e armazenamento (`supabase/migrations/`)

### 4.1 Tabela

```sql
create table public.shared_links (
  id          text primary key,            -- 10 caracteres base62, gerado no banco
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  kind        text not null check (kind in ('deck')),  -- 'tierlist' depois (04-TIERLISTS.md)
  record_id   text not null,               -- id do deck do usuário (para "Atualizar")
  code        text not null check (length(code) <= 20000), -- código GADB1
  title       text not null check (length(title) <= 120),
  description text not null check (length(description) <= 300),
  image_path  text,                        -- caminho no bucket
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
```

- RLS ligado. Políticas para `authenticated`: `select`, `insert`, `update`, `delete` só das
  próprias linhas. **Nenhuma** política para `anon`.
- `id` gerado por função no banco (bytes aleatórios → base62), com nova tentativa em colisão.
- Limites: até 200 links por conta (gatilho), e o limite de gravações por minuto já existente
  (`write_rate_limit`) estendido a esta tabela.
- `get_shared_link(p_id text)` `security definer`, `stable`, `execute` para `anon` e
  `authenticated`: devolve `code, title, description, image_path, updated_at` de **um** id, ou nada.
- `delete_my_account` passa a apagar os links da conta (o `on delete cascade` cobre a tabela).

### 4.2 Storage

- Bucket `share-previews`, **leitura pública** (os crawlers precisam baixar a imagem sem login).
- Gravação: só `authenticated`, só em `<user_id>/<link_id>.jpg`, tipo `image/jpeg`, até 400 KB.
- **Verificar:** como apagar os arquivos ao excluir a conta. Nas versões atuais do Supabase, apagar
  linhas de `storage.objects` por SQL é desaconselhado ou bloqueado. Proposta: o app apaga os
  arquivos pela API do Storage antes de chamar `delete_my_account`; documente o que sobra se essa
  etapa falhar e confirme a abordagem no painel/documentação do Supabase antes de implementar.

## 5. Página `/s/:id` (`api/share-page.ts`)

- `vercel.json`: reescrita `/s/:id` → `/api/share-page?id=:id` e entrada em `functions`.
- Lê `get_shared_link` pela API REST com a chave pública (variáveis de ambiente do servidor,
  mesmos valores de `VITE_SUPABASE_*`; documentar em `DEPLOYMENT.md`).
- Resposta HTML mínima, com **todo** texto escapado:
  - `og:title` = nome do deck; `og:description` = "Champion · Formato · Main N · Material N";
  - `og:image` = URL pública da imagem com `?v=<updated_at>` (força recarga após atualizar),
    `og:image:width/height` 1200×630, `twitter:card` `summary_large_image`, `og:url`;
  - `<meta name="robots" content="noindex">` e cabeçalho `X-Robots-Tag: noindex`;
  - redirecionamento para `/#/share/<code>` (`<meta http-equiv="refresh" content="0">` + link
    visível). O visualizador do deck compartilhado atual não muda.
- `Cache-Control: public, s-maxage=300, stale-while-revalidate=86400`.
- Id inexistente/revogado: 404 com página simples e link para o início (sem vazar se o id já
  existiu).
- CSP própria da resposta, restrita (sem scripts).
- Nome ofensivo: reaproveite `core/moderation/name-check` ao criar o link (o mesmo cuidado já usado
  nos nomes).

## 6. Interface

- **Exportar → Link e código** ganha a seção **"Link com prévia"**:
  - sem conta: "Entre para criar um link curto com prévia" (abre o login);
  - com conta: botão **Criar link**. Gera a imagem 1200×630 (novo preset "Prévia de link" no
    `renderDeckImage`, mesmas zonas escolhidas na exportação de imagem, Maybeboard fora por
    padrão), envia, cria a linha e mostra o link com **Copiar** e **Compartilhar…**;
  - deck já tem link: mostra o link, **Atualizar** (reenvia código e imagem, mantém o id) e
    **Revogar** (apaga linha e imagem, com confirmação).
- **Código para embutir** (mesma seção, depois de criado o link): abas HTML, Markdown e BBCode,
  cada uma com Copiar. Ex. Markdown: `[![Nome do deck](URL da imagem)](URL curta)`.
- **Menu da conta → "Meus links"**: lista (nome, data, deck de origem), copiar, atualizar, revogar.
- Sem conexão: botões desativados com o motivo.
- Política de privacidade (`/privacy.html`): explicar que links curtos e imagens ficam no servidor,
  acessíveis a quem tiver o link, até serem revogados ou a conta ser excluída.
- Textos em `en`/`pt-BR`; JPEG ~0,85 de qualidade, reduzindo se passar de 400 KB.

## 7. Etapa opcional: `<iframe>`

Só depois da etapa principal e se houver pedido. Rota `/embed/:id` na mesma função, devolvendo uma
lista compacta (nomes e quantidades por zona) sem scripts. Exige cabeçalhos próprios no
`vercel.json` para essa rota: `frame-ancestors *` e **sem** `X-Frame-Options: DENY` (hoje aplicados
a tudo). Revisar com cuidado a ordem das regras de `headers` da Vercel.

## 8. Testes

- `core`: montagem do título/descrição a partir do deck (função pura); escape de HTML da página.
- Função: id válido, inexistente, caracteres inválidos no id, nome com HTML, erro do Supabase
  (responde 503 sem quebrar).
- Migração: testar as políticas com dois usuários e com `anon` (não lista, não lê direto, só pela
  RPC).
- e2e com Supabase simulado (padrão do `e2e:account`): criar, atualizar, revogar, "Meus links".
- **Verificação manual obrigatória** antes de dar como concluído: colar um link real no Discord,
  WhatsApp, Telegram e X e registrar o resultado (e limites de tamanho de imagem de cada um) em
  `IMPORT-EXPORT.md`.

## 9. Documentação e versão

`IMPORT-EXPORT.md` (§3.2 "Link com prévia"), `ACCOUNTS.md` (tabela, bucket, exclusão de conta),
`DEPLOYMENT.md` (variáveis da função, migrações a rodar), `ARCHITECTURE.md`, `ROADMAP.md`,
`CHANGELOG.md` e versão.

## 10. Ordem de implementação

1. Migração (tabela, id, RPC, limites) + testes de política.
2. Preset 1200×630 no `renderDeckImage`.
3. Criação/atualização/revogação no app + Storage.
4. Função `share-page` + reescrita.
5. "Meus links", código para embutir, privacidade.
6. Verificação real nos apps de mensagem; documentação; versão.

## 11. Dúvidas em aberto

1. Link como foto do momento (proposta) ou sempre a versão atual do deck sincronizado? A versão
   "viva" exigiria ler o deck do `user_records` publicamente, o que contraria a RLS atual.
2. Limite de links por conta (proposta: 200).
3. O `<iframe>` (§7) é desejado?
