/* global localStorage, document */
// Aplica o tema escolhido (claro/escuro) antes da primeira pintura, evitando um
// "piscar" do tema errado. Arquivo externo (não inline) por causa da CSP
// `script-src 'self'`. A mesma chave é usada por src/ui/ThemeToggle.tsx.
try {
  var theme = localStorage.getItem('ga-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch {
  // Sem acesso ao armazenamento: segue o tema do sistema.
}
