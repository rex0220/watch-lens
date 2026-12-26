import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { readAddress } from './hooks/use-shared';
import type { Arrival } from './model/shared-look';
import './theme.css';

const root = document.getElementById('root');
if (root === null) throw new Error('#root がありません');

const start = (given: Arrival): void =>
  createRoot(root).render(
    <StrictMode>
      <App given={given} />
    </StrictMode>,
  );
// 機構の入った URL だけは、展開し終えてから描く（docs/architecture.md 5.22）
const first = readAddress();
if (first instanceof Promise) void first.then(start);
else start(first);
