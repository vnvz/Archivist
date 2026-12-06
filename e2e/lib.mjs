// Utilitários compartilhados pelos testes ponta a ponta (navegador headless).
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

export const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173/';
export const SHOTS = fileURLToPath(new URL('./screenshots/', import.meta.url));

/** Navegadores Chromium comuns; sobrescreva com E2E_BROWSER_PATH. */
const CANDIDATES = [
  process.env.E2E_BROWSER_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
].filter(Boolean);

/**
 * Abre o navegador. `uiLocale`: idioma da interface gravado em cada contexto
 * novo antes do app carregar (chave `ga-locale`). As suítes escritas com os
 * textos em português usam o padrão `pt-BR`; `null` deixa o app no idioma
 * padrão (inglês), como num primeiro acesso — usado por `e2e/i18n.e2e.mjs`.
 */
export async function launchBrowser({ uiLocale = 'pt-BR' } = {}) {
  const executablePath = CANDIDATES.find((path) => existsSync(path));
  if (!executablePath) {
    throw new Error('Nenhum Chrome/Edge encontrado. Defina E2E_BROWSER_PATH.');
  }
  mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({
    executablePath,
    headless: process.env.E2E_HEADED !== '1',
  });
  if (uiLocale) {
    // `browser.newPage()` também passa por `newContext`.
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (options) => {
      const context = await newContext(options);
      await context.addInitScript((locale) => {
        try {
          // Só se ainda não houver escolha: trocar de idioma num teste continua valendo.
          if (!localStorage.getItem('ga-locale')) localStorage.setItem('ga-locale', locale);
        } catch {
          // about:blank e afins não têm localStorage.
        }
      }, uiLocale);
      return context;
    };
  }
  return browser;
}

/**
 * Rejeições não tratadas durante o teste. O Playwright 1.49 rejeita uma promessa interna sem
 * ninguém esperando por ela quando um contexto fecha antes de uma sessão do Chromium terminar de
 * iniciar (`CRSession.dispose` → `TargetClosedError` em `crPage.js`). O Bun imprimia isso no meio
 * do log sem que nenhum teste tivesse falhado. Só esse caso é ignorado; qualquer outra rejeição
 * não tratada passa a **reprovar** o script (antes ela só era impressa).
 */
const strayRejections = [];

/** A rejeição é o ruído interno do Playwright ao fechar um alvo (e nada mais)? */
export function isPlaywrightClosedNoise(reason) {
  return (
    reason instanceof Error &&
    reason.name === 'TargetClosedError' &&
    /playwright-core[\\/]lib[\\/]server[\\/]chromium[\\/]crPage\.js/.test(reason.stack ?? '')
  );
}

process.on('unhandledRejection', (reason) => {
  if (isPlaywrightClosedNoise(reason)) return;
  strayRejections.push(reason);
  console.error('Rejeição não tratada:', reason);
});

/** Registro de verificações com saída legível e código de saída. */
export function createReport() {
  const results = [];
  return {
    ok(name, pass, info = '') {
      results.push({ name, pass });
      console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? ` — ${info}` : ''}`);
    },
    finish() {
      if (strayRejections.length > 0) {
        results.push({ name: 'sem rejeições não tratadas', pass: false });
        console.log(`FAIL  sem rejeições não tratadas — ${strayRejections.length}`);
      }
      const failed = results.filter((r) => !r.pass).length;
      console.log(`\n${results.length - failed}/${results.length} verificações ok`);
      return failed === 0 ? 0 : 1;
    },
  };
}

/** Coleta erros de console, exceções e falhas de rede de uma página. */
export function collectErrors(page, label) {
  const errors = [];
  // "Failed to load resource: ... 503" não diz qual recurso: o endereço vem em `location()`.
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const url = /^Failed to load resource/.test(m.text()) ? m.location()?.url : '';
    errors.push(`[${label}] ${m.text()}${url ? ` (${url})` : ''}`);
  });
  page.on('pageerror', (e) => errors.push(`[${label}] pageerror: ${e.message}`));
  page.on('requestfailed', (r) =>
    errors.push(`[${label}] requestfailed: ${r.url()} ${r.failure()?.errorText}`),
  );
  return errors;
}

/**
 * Clica numa ação do cabeçalho do editor (Importar, Versões, Exportar, Duplicar…).
 * Se ela não estiver à vista (celular; ou Duplicar/Excluir, sempre no menu), abre
 * o menu "Mais" antes do clique.
 */
export async function editorAction(page, name, role = 'button') {
  const direct = page.locator('main .editor-header').getByRole(role, { name });
  if ((await direct.count()) && (await direct.first().isVisible())) {
    await direct.first().click();
    return;
  }
  const more = page.locator('main .more-menu__toggle');
  if ((await more.count()) && (await more.isVisible())) {
    if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
    await page.locator('main .more-menu__panel').getByRole(role, { name }).click();
    return;
  }
  await page.getByRole(role, { name }).click();
}

/** Largura do documento e elementos que ultrapassam a viewport. */
export function horizontalOverflow(page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const offenders = [...document.querySelectorAll('body *')]
      .filter(
        (e) =>
          e.getBoundingClientRect().right > width + 1 &&
          getComputedStyle(e).position !== 'fixed' &&
          !e.closest('dialog:not([open])'),
      )
      .slice(0, 5)
      .map((e) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`);
    return { scrollWidth: document.documentElement.scrollWidth, width, offenders };
  });
}

/**
 * Espera até `predicate` (executada na página) ser verdadeira. Substitui
 * `page.waitForFunction`, que avalia texto como código e é bloqueado pela
 * Content-Security-Policy do build de produção (sem 'unsafe-eval').
 */
export async function waitFor(page, predicate, arg = null, { timeout = 30000 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    if (await page.evaluate(predicate, arg)) return;
    if (Date.now() > end) throw new Error(`waitFor: ${timeout} ms sem ${predicate}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/**
 * Cartas numa zona do editor, lidas do cabeçalho. O Sideboard em formatos com
 * limite de pontos mostra "X / 15 pts" (F05): a contagem de cartas fica no balão.
 */
export async function zoneCount(page, zone) {
  const count = page.locator(`#zone-${zone} .deck-zone__count`);
  const bubble = count.locator('.points-tip__bubble');
  const text = (await bubble.count()) > 0 ? await bubble.textContent() : await count.textContent();
  return Number.parseInt(text, 10);
}
