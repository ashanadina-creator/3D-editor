import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { GlobalLoadingProvider } from './components/GlobalLoadingOverlay';
import { RuntimeErrorMonitor } from './components/RuntimeErrorMonitor';
import { DataBlockProvider } from './engine/dataBlocks';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <RuntimeErrorMonitor>
    <GlobalLoadingProvider>
      <DataBlockProvider><App /></DataBlockProvider>
    </GlobalLoadingProvider>
  </RuntimeErrorMonitor>
);

// Register the PWA worker at Vite's base path so GitHub Pages project
// deployments (/3D-editor/) and root deployments both use the right scope.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const baseUrl = import.meta.env.BASE_URL;
    navigator.serviceWorker.register(`${baseUrl}sw.js`, { scope: baseUrl })
      .catch((error) => console.warn('Zeliya3D offline support could not be enabled:', error));
  });
}
