/* global localStorage, document */
// Aplica as preferências salvas antes da primeira pintura: tema (claro/escuro),
// evitando um "piscar" do tema errado, e idioma (atributo `lang`). Arquivo
// externo (não inline) por causa da CSP `script-src 'self'`. As mesmas chaves
// são usadas por src/ui/ThemeToggle.tsx e src/i18n/store.ts.
try {
  var theme = localStorage.getItem('ga-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  var locale = localStorage.getItem('ga-locale');
  if (locale === 'en' || locale === 'pt-BR') document.documentElement.lang = locale;
} catch {
  // Sem acesso ao armazenamento: tema do sistema e idioma padrão (inglês).
}
