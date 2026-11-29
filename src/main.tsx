import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// After a new deploy, files of the previous build disappear from GitHub Pages.
// A tab opened before the deploy then fails to load a lazy chunk: reload once
// to pick up the new build. Participant progress is kept in localStorage.
window.addEventListener('vite:preloadError', (event) => {
  const key = 'tf:chunk-reload';
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(key) ?? 0);
  } catch {
    /* ignore */
  }
  if (Date.now() - last < 15000) return; // already tried: show the error instead of looping
  try {
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    /* ignore */
  }
  event.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
