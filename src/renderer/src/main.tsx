import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { appName, setLang } from '../../core/i18n';
import './styles.css';

// The language comes first: the interface is loaded only after it is set.
void (async () => {
  const { language } = await window.api.info();
  setLang(language);
  document.documentElement.lang = language;
  if (document.title === 'Bills Tracker') document.title = appName();
  const { App } = await import('./App');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
})();
