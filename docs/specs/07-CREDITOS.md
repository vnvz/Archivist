# 07 — Créditos do lead dev (maintainer)

Status: **implementado (0.11.3, 2026-11-26).**

Respostas às dúvidas do §9 (usuário, 2026-11-26): sem link de perfil por enquanto (`profileUrl: null`; preencher em `credits.ts` ativa o link); rótulo "Lead dev" também em PT-BR; `LICENSE` passa a `maintainer and Archivist contributors`; páginas legais identificam o mantenedor; imagem exportada e proxies seguem sem crédito (recomendação do §5.3). Em `terms.html`, que não mencionava o mantenedor, a identificação entrou na seção de contato.

## 1. Objetivo

Registrar, de forma discreta e consistente, o crédito de **maintainer** (nick no Omnidex de Grand Archive) como **lead dev** do Archivist, nos lugares onde a autoria é esperada: site, páginas legais, metadados e documentação do repositório.

Fora de escopo: uma página "Sobre" dedicada, lista de contribuidores, doações/patrocínio, mudança de marca.

## 2. Decisões do usuário (2026-11-26)

- Nome exibido: **maintainer**. Papel: **lead dev**. Plataforma de referência: **Omnidex** (GA).

## 3. Estado atual (verificado no repositório em 2026-11-26)

| Local | Hoje |
| --- | --- |
| Rodapé do site (`apps/web/src/App.tsx`, 4 linhas `<p>`) | dados oficiais · "projeto de fã" · Privacidade/Termos/Feedback · versão. Sem autoria. |
| `apps/web/src/i18n/en.ts` e `pt-BR.ts` (`app.footerData`, `app.footerFan`) | textos do rodapé |
| Home (`HomeIntro`/`Home.tsx`, `fanNote`) | aviso de projeto de fã, sem autoria |
| Imagem exportada (`features/export/deck-image.ts`, `image.footer`) | "Archivist" + "Cartas e imagens: Grand Archive · projeto de fã" |
| Folha de proxies (`print.footer`) | "Proxy para playtest — Archivist" |
| `public/privacy.html`, `public/terms.html` | falam em "mantenedor" sem identificá-lo; rodapé de projeto de fã |
| `LICENSE` | `Copyright (c) 2026 vnvz and Archivist contributors` |
| `README.md`, `SECURITY.md` | "mantenedor" anônimo; sem seção de autoria |
| `package.json` (raiz e `apps/web`) | sem campo `author` |
| `apps/web/index.html` | sem `<meta name="author">` |

## 4. Decisão de arquitetura: fonte única

Novo `apps/web/src/credits.ts`, sem dependências:

```ts
export const CREDITS = {
  name: 'maintainer',
  platform: 'Omnidex',
  profileUrl: null as string | null, // preencher se quiser link (ver §9)
} as const;
```

- Só o **nome** e o **link** vivem aqui; o **papel** ("lead dev") é texto traduzível e vai nos dicionários (CLAUDE.md §1.1: todo texto visível em `en.ts`/`pt-BR.ts`).
- Páginas estáticas (`privacy.html`, `terms.html`) e arquivos Markdown não importam TS: o texto é escrito à mão e um **teste** garante que contêm o mesmo nome (§7).

## 5. Onde aplicar

### 5.1 Obrigatórios

1. **Rodapé do site** (`App.tsx`): nova linha entre `footerFan` e os links.
   - EN: `Lead dev: maintainer (Omnidex)` · PT-BR: `Lead dev: maintainer (Omnidex)` (termo mantido em inglês; ver §9).
   - Chaves novas: `app.footerCredit` (rótulo/papel) em `en.ts` e `pt-BR.ts`. O nome vem de `CREDITS`.
   - Se `profileUrl` existir: nome como `<a target="_blank" rel="noopener noreferrer">`, com foco visível e `aria-label` traduzido ("maintainer, perfil no Omnidex, abre em nova aba"). Sem URL: texto simples.
   - Mesma classe `muted small`; sem novo CSS além, se preciso, de espaçamento em `.app-footer`. Conferir quebra de linha em 360 px.
2. **`privacy.html` e `terms.html`**: identificar o mantenedor onde o texto já diz "maintainer/mantenedor" (primeira ocorrência de cada seção de contato): "the maintainer (maintainer, lead dev)" / "o mantenedor (maintainer, lead dev)". Não incluir e-mail nem dados pessoais; o contato continua sendo o formulário. Atualizar a data de "última atualização" da página de privacidade se existir.
3. **`README.md`**: seção curta "Créditos" (após "Licença"): "Desenvolvimento: maintainer (lead dev; Omnidex)". Manter a linha de projeto de fã.
4. **`package.json` (raiz e `apps/web`)**: `"author": "maintainer"` (sem e-mail nem URL, salvo decisão do §9).
5. **`apps/web/index.html`**: `<meta name="author" content="maintainer" />`.

### 5.2 Recomendados

6. **`SECURITY.md`**: trocar "the maintainer"/"o mantenedor" por "the maintainer (maintainer)" na primeira menção, em EN e PT.
7. **`CHANGELOG.md`**: entrada da versão (§8). **`ROADMAP.md`**: item na fase vigente ou no registro de decisões (data e escopo). **`docs/ARCHITECTURE.md`**: 2 linhas na subseção de i18n/rodapé sobre `credits.ts`.

### 5.3 Decisão em aberto (recomendo **não** alterar)

8. **Imagem exportada** (`image.footer`) e **folha de proxies** (`print.footer`): são arquivos que os usuários compartilham com os próprios decks; a marca "Archivist" já identifica a ferramenta, e o rodapé do 16:9 tem pouco espaço. Se quiser mesmo assim, a mudança é só nas duas strings `image.footer` (ex.: `… · Archivist por maintainer`) e exige conferir que o texto não corta em nenhum dos formatos (Stories, feed, quadrado, X, 16:9) nem altera `image-resample`/testes de imagem.

## 6. Interface e acessibilidade

- Rodapé em desktop, tablet e celular sem rolagem horizontal (`bun run e2e:responsive`).
- Contraste do texto/link nos três temas (axe nos e2e já existentes).
- Link externo: ícone de "nova aba" não é necessário; o `aria-label` informa.
- Idioma: nenhum texto de crédito fixo no componente.

## 7. Testes

- `apps/web/test/credits.test.ts` (Bun):
  - `CREDITS.name` é não vazio e sem espaços nas pontas;
  - `public/privacy.html`, `public/terms.html`, `README.md`, `SECURITY.md` e `apps/web/index.html` contêm `CREDITS.name`;
  - `apps/web/package.json` e `package.json` têm `author` igual a `CREDITS.name`;
  - se `profileUrl` for não nulo, começa com `https://`.
- Paridade `en`/`pt-BR`: a chave `app.footerCredit` existe nos dois (o typecheck já cobre se o tipo do dicionário for compartilhado; conferir).
- e2e (suíte de idiomas/rodapé existente): rodapé exibe "maintainer" em EN e PT-BR; se houver link, `target="_blank"` e `rel` com `noopener`.
- `version.test.ts` continua passando com a nova versão e entrada do CHANGELOG.

## 8. Versão e documentação

Entrega única, **0.11.2 → 0.11.3** (melhoria, `z`). Atualizar `apps/web/package.json`, `CHANGELOG.md` (entrada no topo), `ROADMAP.md` e `ARCHITECTURE.md`. Ao concluir: `bun run check` e `bun run e2e` (mexe na interface).

## 9. Dúvidas em aberto (responder antes de implementar)

1. **Link do perfil no Omnidex**: informe a URL do seu perfil. Não vou presumir o formato. Sem URL, o nome fica como texto.
2. **Rótulo do papel em PT-BR**: manter "Lead dev" ou usar "Desenvolvedor líder"?
3. **`LICENSE`**: hoje diz `vnvz and Archivist contributors`. Manter como está (linha de direitos autorais é jurídica), acrescentar "(maintainer)" ao lado, ou substituir? Se `vnvz` e maintainer são a mesma pessoa, recomendo acrescentar; mudar a titularidade é decisão sua.
4. **Imagem exportada e proxies** (§5.3): manter sem crédito (recomendado) ou incluir?
5. **Privacidade**: identificar o mantenedor pelo nick nas páginas legais é intencional? Isso associa publicamente o nick ao serviço que recebe mensagens do formulário.

## 10. Ordem de implementação

1. `credits.ts` + teste → 2. strings i18n + rodapé → 3. páginas legais, `index.html`, `package.json`s → 4. README, SECURITY, LICENSE (conforme §9) → 5. e2e → 6. versão, CHANGELOG, ROADMAP, ARCHITECTURE → 7. `bun run check` e `bun run e2e`.
