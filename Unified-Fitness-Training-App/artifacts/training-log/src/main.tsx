import { createRoot } from 'react-dom/client';

import App from './App';
import { watchForUpdates } from './lib/app-updates';
import { handleEditNavigation } from './lib/edit-navigation';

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
