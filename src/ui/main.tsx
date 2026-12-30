import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { openAddress } from './hooks/use-shared';
import './theme.css';

const root = document.getElementById('root');
if (root === null) throw new Error('#root がありません');

openAddress((given, demo, hash) =>
  createRoot(root).render(
    <StrictMode>
      <App given={given} demo={demo} hash={hash} />
    </StrictMode>,
  ),
);
