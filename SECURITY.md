# Security policy / Política de segurança

## Reporting a vulnerability

If you find a security problem in Archivist (for example, a way to read or change another
account's decks), please report it privately through the site's contact form:
<https://archivist-ga.vercel.app/#/feedback>, choosing the **Security** type, with the steps to
reproduce it. Security reports go straight to the maintainer's (maintainer) email and are never published.
You'll get an answer as soon as possible (leave a contact email in the form), and the fix will be
credited to you if you want.

Please don't test against other people's accounts or data, and don't run load tests against the
live site.

## Reportar uma vulnerabilidade

Se você encontrar um problema de segurança no Archivist (por exemplo, um jeito de ler ou alterar os
decks de outra conta), reporte em particular pelo formulário de contato do site:
<https://archivist-ga.vercel.app/#/feedback>, escolhendo o tipo **Segurança**, com os passos para
reproduzir. Relatos de segurança vão direto para o e-mail do mantenedor (maintainer) e nunca são publicados. A
resposta vem assim que possível (deixe um e-mail de contato no formulário), e a correção leva o
seu crédito, se você quiser.

Não teste usando contas ou dados de outras pessoas e não faça testes de carga no site publicado.

## Scope / Escopo

- Website: <https://archivist-ga.vercel.app/>
- How accounts and data are protected / como as contas e os dados são protegidos:
  [`docs/ACCOUNTS.md`](docs/ACCOUNTS.md), [`docs/QUALITY.md`](docs/QUALITY.md) §4
- Threat model / modelo de ameaça: the client is never trusted. The database validates every
  saved record and enforces per-account quotas; public pages re-filter what they publish. Deck
  legality and card existence are not checked server-side (by design). / O cliente nunca é
  confiável: o banco valida cada registro gravado e aplica cotas por conta; as páginas públicas
  refiltram o que publicam. Legalidade do deck e existência da carta não são conferidas no
  servidor (por decisão). Detalhes: [`docs/ACCOUNTS.md`](docs/ACCOUNTS.md) §10.
