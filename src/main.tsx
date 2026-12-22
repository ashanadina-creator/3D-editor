import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { RuntimeErrorMonitor } from './components/RuntimeErrorMonitor';
import { DataBlockProvider } from './engine/dataBlocks';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <RuntimeErrorMonitor>
    <DataBlockProvider><App /></DataBlockProvider>
  </RuntimeErrorMonitor>
);
