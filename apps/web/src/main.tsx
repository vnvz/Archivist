import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { registerServiceWorker } from './pwa/register';
// Fontes servidas pelo próprio site, baixadas só quando usadas (OFL-1.1): Cinzel na marca
// (~26 KB) e Alice nos títulos (~26 KB, só o subconjunto latino que a página usa).
import '@fontsource-variable/cinzel';
import '@fontsource/alice';
// Folha de estilo por área, na ordem da cascata (styles/index.css).
import './styles/index.css';
import { installErrorReporting } from './errors/report-errors';
import { startUsage } from './usage/usage';
import { adoptConsentRequest } from './features/connect/consent-request';

// Pedido de conexão de um app (`/oauth/consent`): vira a tela `#/connect` antes de montar o app.
adoptConsentRequest();

registerServiceWorker();
// Erros não tratados em produção: relatório técnico, sem dados pessoais (errors/report-errors.ts).
if (import.meta.env.PROD) installErrorReporting();
// Contagens anônimas de uso, sem cookies nem identificador (usage/usage.ts; docs/ADMIN.md).
startUsage();

const root = document.getElementById('app');
if (!root) throw new Error('Elemento #app não encontrado em index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
