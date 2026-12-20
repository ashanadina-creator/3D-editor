import {createRoot} from 'react-dom/client';
import App from './App.tsx';\nimport { DataBlockProvider } from './engine/dataBlocks';
import './index.css';

createRoot(document.getElementById('root')!).render(<DataBlockProvider><App /></DataBlockProvider>);
