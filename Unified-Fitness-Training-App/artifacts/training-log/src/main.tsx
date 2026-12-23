import { createRoot } from 'react-dom/client';

import App from './App';
import { watchForUpdates } from './lib/app-updates';
import { handleEditNavigation } from './lib/edit-navigation';

import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-sans/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import './index.css';

window.addEventListener('popstate', handleEditNavigation);
createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    const base = import.meta.env.BASE_URL;
    try {
      const registration = await navigator.serviceWorker.register(base + 'sw.js', { scope: base });
      watchForUpdates(registration);
    } catch {
      // The online app can still run if service workers are blocked.
    }
  });
}
