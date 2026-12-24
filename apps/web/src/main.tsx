import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { laoFormWords } from './lib/formwords';
import { ThemeProvider } from './lib/theme';
import './styles.css';

laoFormWords();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </StrictMode>,
);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// A tapped notification asks the open app to show a screen.
navigator.serviceWorker?.addEventListener('message', (e: MessageEvent<{ type?: string; hash?: string }>) => {
  if (e.data?.type === 'open' && e.data.hash?.startsWith('#/')) window.location.hash = e.data.hash;
});
