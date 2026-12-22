import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '../ui/components/ErrorBoundary';
import { ToastProvider } from '../ui/components/Toast';
import { applyCachedTheme } from '../ui/theme';
import '../ui/styles/global.css';

export function mount(node: ReactNode) {
  applyCachedTheme();
  // A file dropped outside a drop zone would replace the page with that file.
  for (const type of ['dragover', 'drop'] as const) window.addEventListener(type, (e) => e.preventDefault());
  const container = document.getElementById('root');
  if (!container) throw new Error('LiteChat: #root element missing');
  createRoot(container).render(
    <StrictMode>
      <ErrorBoundary>
        <ToastProvider>{node}</ToastProvider>
      </ErrorBoundary>
    </StrictMode>,
  );
}
