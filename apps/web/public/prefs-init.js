/* global localStorage, document */
// Aplica as preferências salvas antes da primeira pintura: tema (claro, escuro ou
// Midnight), evitando um "piscar" do tema errado, e idioma (atributo `lang`). Arquivo
// externo (não inline) por causa da CSP `script-src 'self'`. As mesmas chaves e cores
// são usadas por src/ui/theme.ts e src/i18n/store.ts.
try {
  var colors = { light: '#f3efe6', dark: '#10131b', midnight: '#000000' };
  var theme = localStorage.getItem('ga-theme');
  if (theme === 'light' || theme === 'dark' || theme === 'midnight') {
    document.documentElement.dataset.theme = theme;
    // Barra do navegador na cor do tema escolhido (as metas já foram lidas: vêm antes).
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', colors[theme]);
  }
  var locale = localStorage.getItem('ga-locale');
  if (locale === 'en' || locale === 'pt-BR') document.documentElement.lang = locale;
} catch {
  // Sem acesso ao armazenamento: tema do sistema e idioma padrão (inglês).
}
