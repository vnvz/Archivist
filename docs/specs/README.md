# Especificações de features futuras

Documentos técnicos para implementação pelo Claude Code. **Implementados: 05** (0.6.0), **01** (0.7.0), **06**
(0.8.0), **04** (0.9.0) **e 03** (0.10.0; links conferidos nas redes sociais em 2026-11-27), em 2026-11-24. **02 descartado** pelo usuário (não é
necessário). Cada
documento é autocontido: objetivo, decisões do usuário, fatos verificados (com fonte e data),
arquitetura proposta, interface, testes, documentação e ordem de implementação.

Antes de implementar qualquer um, siga o fluxo do `CLAUDE.md` (§3): leia o documento inteiro,
confira o código atual (pode ter mudado desde 2026-11-24), apresente um plano breve e resolva as
**dúvidas em aberto** de cada documento com o usuário antes de codar a parte afetada.

## Índice

| # | Documento | Resumo | Depende de |
| --- | --- | --- | --- |
| 01 | [`01-MAO-DE-EXEMPLO.md`](01-MAO-DE-EXEMPLO.md) | Mão inicial simulada pelo Spirit do deck, compras por turno e probabilidade de ver cartas relevantes. **Implementado (0.7.0).** | — |
| 02 | [`02-CONTADOR-CHAMPION.md`](02-CONTADOR-CHAMPION.md) | Contador de dano com Champion escolhido: vida restante sincronizada com o dano. **Descartado (2026-11-24).** | — |
| 03 | [`03-LINKS-COM-PREVIA.md`](03-LINKS-COM-PREVIA.md) | Link curto com prévia (imagem e título) no Discord/WhatsApp e código para embutir. **Implementado (0.10.0); links conferidos nas redes sociais (2026-11-27).** | Contas (já no ar) |
| 04 | [`04-TIERLISTS.md`](04-TIERLISTS.md) | Página para montar tierlists de GA (Champions e outros assuntos), exportar e compartilhar. **Implementado (0.9.0).** | — (03 opcional) |
| 05 | [`05-AGRUPAR-ORDENAR.md`](05-AGRUPAR-ORDENAR.md) | Agrupar e ordenar a lista do deck por tipo, custo, elemento etc. **Implementado (0.6.0).** | — |
| 06 | [`06-PRINT-AND-PLAY.md`](06-PRINT-AND-PLAY.md) | Página de impressão de proxies (playtest e cartas do Proxia's Vault). **Implementado (0.8.0).** | — |
| 07 | [`07-CREDITOS.md`](07-CREDITOS.md) | Crédito do lead dev (maintainer) no rodapé, páginas legais, metadados e docs. **Implementado (0.11.3).** | — |
| 08 | [`08-SIMULADORES.md`](08-SIMULADORES.md) | Botão "Testar em simulador": copia o deck e abre simuladores online de GA (Clarent, Untap, etc.); link de deck legível por simuladores. **No backlog (2026-11-27):** não implementar sem novo pedido. | 03 (só o nível B) |
| 09 | [`09-LOG-DE-TORNEIOS.md`](09-LOG-DE-TORNEIOS.md) | Diário pessoal de torneios: rodadas com Champion/deck do oponente, nome, Bo1/Bo3 e placar, dado (regra do TRG), resultado (com bye) e comentário; lista usada por foto ou decklist salva; estatísticas e CSV. **Implementada (2026-11-27, versão 0.13.0).** | Contas (sincronização) |
| 10 | [`10-VALIDACAO-NO-SERVIDOR.md`](10-VALIDACAO-NO-SERVIDOR.md) | Correção de segurança: validação do conteúdo no banco (Supabase), limites de tamanho, moderação e caminhos de imagem em links públicos, endurecimento de `/api/client-error`. **Implementada (2026-11-29, versão 0.14.2); migração aplicada e verificada em produção (`ACCOUNTS.md` §10.5).** | Contas, 03, 09 |
| 11 | [`11-WANTLIST-PARA-LOJAS.md`](11-WANTLIST-PARA-LOJAS.md) | Wantlist para lojas: CSV com links, botão "Comprar no TCGplayer" (Mass Entry de GA, não documentado) e links de coleção do CoreTCG (sem carrinho). **Especificada (2026-12-02), não iniciada; aguarda confirmação do usuário (§8).** | Preços (Fase 17), Wantlist (Fase 12) |
| 12 | [`12-BINDER.md`](12-BINDER.md) | Binder: coleção pessoal em vários binders com nome; carta, edição, acabamento (Normal, Foil, Curio Foil), condição e quantidade; valor de referência (com o preço do Curio Foil), texto/CSV e importação com prévia. **Implementado (2026-12-03, versão 0.15.0); migração do Supabase aplicada pelo usuário (2026-12-03).** | Preços (Fase 17), Contas |
| 13 | [`13-EXPORTAR-PARA-O-CLAUDE.md`](13-EXPORTAR-PARA-O-CLAUDE.md) | Pessoal do mantenedor (só admins): (A) hotfix com link do painel de administração no menu da conta; (B) pacote Markdown com decks escolhidos, wantlists, log de torneios e binders para um Projeto do app do Claude, sem custo de API. **Implementada (2026-12-04): parte A na versão 0.15.1 (migração aplicada pelo usuário em 2026-12-04); parte B, tela "Metagame" (`#/metagame`), na versão 0.16.0.** | Contas, painel de admin (`ADMIN.md`) |

Ordem sugerida, da mais simples e independente para a mais ampla: 05 → 01 → 02 → 06 → 04 → 03.
Cada uma é uma entrega separada (fase nova do ROADMAP, sobe o `y` da versão, ver `CHANGELOG.md`).

## Decisões do usuário (2026-11-27)

- Integração com simuladores online por um botão (08): especificada e mantida **no backlog**.
- Log de torneios (09): bye é um resultado que o jogador escolhe e conta como vitória; empate
  intencional é empate; dado conforme o TRG (só no jogo 1; no playoff, decide a colocação);
  Champion adversário como o jogador registrou; lista usada opcional, por foto ou decklist salva.
- Log de resultados de torneios (09). É um diário pessoal e privado, diferente do "meta e
  torneios" descartado em 2026-11-24 (estatísticas públicas de eventos).

## Decisões do usuário (2026-11-24)

- Mão de exemplo com probabilidades, respeitando as regras do jogo (01).
- Contador: escolher o Champion para ligar o dano à vida. **Nenhum outro contador** (Floating
  Memory, level, preparation etc.): a tela do celular ficaria poluída (02).
- Contas já configuradas: links com prévia e código para embutir são viáveis (03). **Sem banco de
  decks públicos no site**: links não são listados, buscáveis nem indexados.
- Meta e torneios: fora por enquanto. No lugar, uma página de **tierlists** (04).
- Compra direta pelo site: fora.
- Conforto de edição: sim para agrupar/ordenar e Print & Play (05, 06). **Fora**: montador de pool
  de Draft/Sealed e comparação entre decks diferentes.

## Estado das contas (verificado em 2026-11-24)

No site publicado (`https://archivist-ga.vercel.app/`):

- O JavaScript publicado contém a URL do projeto Supabase e a chave pública: as variáveis da
  Vercel estão configuradas. O cabeçalho mostra "Sign in" com Google e Discord.
- Leitura anônima na API REST do Supabase: `user_records` responde "permission denied" para
  visitante (tabela existe, RLS/permissões corretas); `user_profiles` existe.
- **Não verificado:** o login completo com cada provedor (exige entrar com uma conta real) e se as
  migrações `delete_my_account`, `write_rate_limit` e `feedback` foram aplicadas. Confira no painel
  do Supabase (Database → Migrations/Functions) e marque o item pendente da Fase 13 no ROADMAP.

## Convenções que valem para todos

- Domínio puro em `packages/core` (sem React, rede ou armazenamento), com testes `bun test`.
- Todo texto visível nos dicionários `apps/web/src/i18n/en.ts` e `pt-BR.ts`.
- Teclado, foco visível, `aria-live` onde houver mudança dinâmica; axe nos e2e, nos três temas.
- Nada de dependência nova sem justificar no `ARCHITECTURE.md`.
- Ao concluir: `bun run check`, e2e da feature (e `bun run e2e` se mexeu na interface),
  `ROADMAP.md`, `ARCHITECTURE.md`, versão em `apps/web/package.json` e `CHANGELOG.md`.
