import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ToastProvider } from '../ui/components/Toast';
import { applyCachedTheme } from '../ui/theme';
import '../ui/styles/global.css';

export function mount(node: ReactNode) {
  applyCachedTheme();
  const container = document.getElementById('root');
  if (!container) throw new Error('LiteChat: #root element missing');
  createRoot(container).render(
    <StrictMode>
      <ToastProvider>{node}</ToastProvider>
    </StrictMode>,
  );
}
