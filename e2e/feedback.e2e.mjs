// Formulário de contato (/api/feedback): abrir pelo rodapé e por #/feedback, validação
// antes do envio, falha com o texto mantido, nova tentativa, sucesso, anexo opcional
// do deck, teclado (Esc), celular e acessibilidade (axe). O destino é SIMULADO
// (page.route): nada é gravado no Supabase nem enviado por e-mail.
// Requer o app em execução. Uso: bun run e2e:feedback
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  BASE,
  SHOTS,
  collectErrors,
  createReport,
  horizontalOverflow,
  launchBrowser,
} from './lib.mjs';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors = collectErrors(page, 'feedback');

/** Destino simulado: responde com a próxima resposta da fila e guarda os corpos. */
const sent = [];
const queue = [];
await ctx.route('**/api/feedback', async (route) => {
  sent.push(JSON.parse(route.request().postData() ?? 'null'));
  const next = queue.shift() ?? { status: 201, body: { ok: true } };
  await route.fulfill({
    status: next.status,
    contentType: 'application/json',
    body: JSON.stringify(next.body),
  });
});

const dialog = page.locator('dialog.modal[open]');
const footerButton = () =>
  page.locator('.app-footer').getByRole('button', { name: 'Reportar um problema ou sugerir algo' });

async function audit(selector) {
  if (!(await page.evaluate('typeof window.axe !== "undefined"'))) await page.evaluate(AXE);
  return page.evaluate(async (sel) => {
    const result = await window.axe.run(document.querySelector(sel), {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return result.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.help}`);
  }, selector);
}

// ---------- #/feedback (link das páginas de privacidade e termos) ----------
await page.goto(`${BASE}#/feedback`);
await dialog.getByRole('heading', { name: 'Contato' }).waitFor({ timeout: 30000 });
ok('#/feedback abre o formulário', await dialog.isVisible());
ok('#/feedback volta para #/ (Voltar não reabre)', new URL(page.url()).hash === '#/');
ok('tipo "Erro" marcado por padrão', await dialog.getByRole('radio', { name: 'Erro' }).isChecked());
const violations = await audit('dialog.modal[open]');
ok('diálogo sem violações WCAG A/AA', violations.length === 0, violations.join(' | '));
await page.keyboard.press('Escape');
await dialog.waitFor({ state: 'detached' }).catch(() => undefined);
ok('Esc fecha o diálogo', (await page.locator('dialog.modal[open]').count()) === 0);

// ---------- Rodapé, validação e teclado ----------
await footerButton().click();
await dialog.waitFor();
await dialog.getByRole('button', { name: 'Enviar' }).click();
ok(
  'descrição vazia: erro no campo e nenhum envio',
  (await dialog.getByText('Descreva o problema ou a sugestão.').isVisible()) && sent.length === 0,
);
ok(
  'descrição vazia: foco vai para o campo, marcado como inválido',
  await page.evaluate(
    () =>
      document.activeElement?.tagName === 'TEXTAREA' &&
      document.activeElement.getAttribute('aria-invalid') === 'true',
  ),
);
const message = 'O botão de exportar imagem não faz nada no Safari 18.';
await page.keyboard.type(message);
await dialog.getByLabel('Seu e-mail (opcional)').fill('nao-e-email');
await dialog.getByRole('button', { name: 'Enviar' }).click();
ok(
  'e-mail inválido: erro específico, nenhum envio',
  (await dialog.getByText('Isto não parece um endereço de e-mail').isVisible()) &&
    sent.length === 0,
);
await dialog.getByLabel('Seu e-mail (opcional)').fill('pessoa@exemplo.com');
ok(
  'armadilha fora da ordem de tabulação',
  (await dialog.locator('input[name="website"]').getAttribute('tabindex')) === '-1',
);

// ---------- Contexto técnico visível antes do envio ----------
await dialog.getByText('Ver o que será enviado').click();
const contextText = await dialog.locator('.feedback-form__context-list').innerText();
ok(
  'contexto mostrado: página, idioma e tela',
  contextText.includes('#/') && contextText.includes('pt-BR') && /\d+×\d+/.test(contextText),
  contextText.replace(/\s+/g, ' ').slice(0, 120),
);
ok(
  'fora do editor não há opção de anexar deck',
  (await dialog.getByLabel('Anexar o deck aberto (nome e cartas)').count()) === 0,
);

// ---------- Falha: texto mantido e nova tentativa ----------
queue.push({ status: 503, body: { error: 'unavailable' } });
await dialog.getByRole('button', { name: 'Enviar' }).click();
await dialog.getByRole('alert').waitFor();
ok(
  'falha no destino: aviso claro com o texto mantido',
  (await dialog.getByRole('alert').innerText()).includes('indisponível') &&
    (await dialog.getByLabel('Descrição').inputValue()) === message,
);
await page.keyboard.press('Escape');
await footerButton().click();
ok(
  'fechar e reabrir mantém o rascunho',
  (await dialog.getByLabel('Descrição').inputValue()) === message &&
    (await dialog.getByLabel('Seu e-mail (opcional)').inputValue()) === 'pessoa@exemplo.com',
);
queue.push({ status: 429, body: { error: 'rate-limited' } });
await dialog.getByRole('button', { name: 'Enviar' }).click();
await dialog.getByRole('alert').waitFor();
ok(
  'limite de envios: aviso e botão "Tentar novamente"',
  (await dialog.getByRole('alert').innerText()).includes('uma hora') &&
    (await dialog.getByRole('button', { name: 'Tentar novamente' }).isVisible()),
);
await dialog.getByRole('button', { name: 'Tentar novamente' }).click();
await dialog.getByText('Obrigado! Sua mensagem foi enviada.').waitFor();
ok(
  'sucesso: confirmação recebe o foco',
  await page.evaluate(() => document.activeElement?.classList.contains('feedback-sent')),
);
const last = sent.at(-1);
ok(
  'corpo enviado: só o esquema, com contexto e sem deck',
  last?.kind === 'bug' &&
    last.message === message &&
    last.email === 'pessoa@exemplo.com' &&
    last.context?.route === '#/' &&
    last.context?.locale === 'pt-BR' &&
    last.deckCode === null &&
    last.website === '' &&
    Object.keys(last).sort().join() === 'context,deckCode,email,kind,message,website',
  JSON.stringify(last).slice(0, 200),
);
await dialog.getByRole('button', { name: 'Fechar' }).click();
await footerButton().click();
ok(
  'depois do sucesso o rascunho começa vazio',
  (await dialog.getByLabel('Descrição').inputValue()) === '',
);

// ---------- Contexto desmarcado e tipo Segurança ----------
await dialog.getByRole('radio', { name: 'Segurança' }).check();
ok(
  'Segurança explica que vai por e-mail, em particular',
  await dialog.getByText('vão em particular para o e-mail do mantenedor').isVisible(),
);
await dialog.getByLabel('Descrição').fill('Consigo ver decks de outra conta pelo link X.');
await dialog.getByLabel('Incluir detalhes técnicos').uncheck();
await dialog.getByRole('button', { name: 'Enviar' }).click();
await dialog.getByText('Obrigado! Sua mensagem foi enviada.').waitFor();
ok(
  'detalhes desmarcados: contexto não é enviado',
  sent.at(-1)?.kind === 'security' && sent.at(-1)?.context === null,
);
await page.keyboard.press('Escape');

// ---------- Anexo opcional do deck aberto ----------
await page.goto(`${BASE}#/decks`);
await page.getByRole('button', { name: 'Novo deck' }).first().click();
await dialog.getByLabel('Nome').fill('Deck do relato');
await dialog.getByRole('button', { name: 'Criar deck' }).click();
await page.locator('.deck-editor').waitFor({ timeout: 30000 });
await footerButton().click();
const deckBox = dialog.getByLabel('Anexar o deck aberto (nome e cartas)');
await deckBox.waitFor();
ok('no editor: opção de anexar o deck, desmarcada', !(await deckBox.isChecked()));
await deckBox.check();
await dialog.getByRole('radio', { name: 'Erro' }).check();
await dialog.getByLabel('Descrição').fill('A validação aponta erro num deck vazio.');
await dialog.getByRole('button', { name: 'Enviar' }).click();
await dialog.getByText('Obrigado! Sua mensagem foi enviada.').waitFor();
ok(
  'deck anexado como código, com rota reduzida ao padrão',
  /^GADB1/.test(sent.at(-1)?.deckCode ?? '') && sent.at(-1)?.context?.route === '#/decks/:id',
  `${sent.at(-1)?.deckCode?.slice(0, 40)} ${sent.at(-1)?.context?.route}`,
);
await page.keyboard.press('Escape');

// ---------- Celular ----------
await page.setViewportSize({ width: 360, height: 740 });
await footerButton().scrollIntoViewIfNeeded();
await footerButton().click();
await dialog.getByText('Ver o que será enviado').click();
const overflow = await horizontalOverflow(page);
ok(
  'celular (360 px): formulário sem rolagem horizontal',
  overflow.scrollWidth <= overflow.width,
  overflow.offenders.join(', '),
);
await page.screenshot({ path: `${SHOTS}feedback-mobile.png` });

// Os 503 e 429 simulados acima aparecem no console do navegador: são esperados.
const unexpected = errors.filter((e) => !/status of (503|429)/.test(e));
ok('sem erros de console ou de rede', unexpected.length === 0, unexpected.slice(0, 5).join(' | '));
await browser.close();
process.exit(report.finish());
