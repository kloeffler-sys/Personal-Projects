import { createRoot } from 'react-dom/client';

import App from './App';
import { handleEditNavigation } from './lib/edit-navigation';

import './index.css';

window.addEventListener('popstate', handleEditNavigation);
createRoot(document.getElementById('root')!).render(<App />);
