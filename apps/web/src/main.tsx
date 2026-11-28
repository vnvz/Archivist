import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { registerServiceWorker } from './pwa/register';
// Fonte dos títulos (Cinzel, OFL-1.1), servida pelo próprio site: ~26 KB, só quando usada.
import '@fontsource-variable/cinzel';
// Folha de estilo por área, na ordem da cascata (styles/index.css).
import './styles/index.css';

registerServiceWorker();

const root = document.getElementById('app');
if (!root) throw new Error('Elemento #app não encontrado em index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
