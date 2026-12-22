import { useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import type { ProviderId } from '../lib/types';
import { send } from '../lib/protocol';
import { pickNewChatModel } from '../lib/settings';
import { useApiKeys, useChat, useChatIndex, useRemoteModels, useSettings } from './hooks/useStorage';
import { applyTheme } from './theme';
import { ChatView } from './components/ChatView';
import { SettingsPanel } from './components/SettingsPanel';
import { SEARCH_ID, Sidebar, type View } from './components/Sidebar';
import { useToast } from './components/Toast';
import styles from './App.module.css';

const ACTIVE_KEY = 'litechat.activeChat';
const NARROW_QUERY = '(max-width: 640px)';

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
  );
}

function readActive(): string | null {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function App({ view }: { view: View }) {
  const toast = useToast();
  const { value: index, loaded: indexLoaded } = useChatIndex();
  const { value: settings, loaded: settingsLoaded } = useSettings();
  const { value: keys, loaded: keysLoaded } = useApiKeys();
  const { value: remote } = useRemoteModels();
  const [selectedId, setSelectedId] = useState<string | null>(readActive);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsProvider, setSettingsProvider] = useState<ProviderId>();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const narrow = useMediaQuery(NARROW_QUERY);
  const creating = useRef(false);

  // The selection is valid while its chat record exists (it is written in the
  // same storage call as the index). Otherwise fall back to the latest chat.
  const selected = useChat(selectedId);
  const selectionValid = !!selectedId && (!selected.loaded || selected.value !== null);
  const fallback = useChat(selectionValid ? null : (index[0]?.id ?? null));
  const chat = selectionValid ? selected.value : fallback.value;
  const activeId = chat?.id ?? null;

  useEffect(() => {
    if (settingsLoaded) applyTheme(settings.theme);
  }, [settings.theme, settingsLoaded]);

  const select = useCallback((id: string) => {
    setSelectedId(id);
    setShowSettings(false);
    setSidebarOpen(false);
    try {
      localStorage.setItem(ACTIVE_KEY, id);
    } catch {
      // ignore
    }
  }, []);

  const newChat = async () => {
    if (creating.current) return;
    creating.current = true;
    try {
      const model = settings.defaultModel ?? chat?.model ?? pickNewChatModel(settings, keys, remote);
      const { chatId } = await send({ type: 'createChat', model });
      select(chatId);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      creating.current = false;
    }
  };

  // Make sure there is always a chat to show.
  const firstChatModel = useEffectEvent(() => settings.defaultModel ?? pickNewChatModel(settings, keys, remote));
  const empty = indexLoaded && settingsLoaded && index.length === 0 && !(selectionValid && selected.value);
  useEffect(() => {
    if (!empty || creating.current) return;
    creating.current = true;
    send({ type: 'createChat', model: firstChatModel() })
      .then(
        ({ chatId }) => select(chatId),
        (err: unknown) => toast(err instanceof Error ? err.message : String(err), 'error'),
      )
      .finally(() => {
        creating.current = false;
      });
  }, [empty, select, toast]);

  const openSettings = (provider?: ProviderId) => {
    setSettingsProvider(provider);
    setShowSettings(true);
    setSidebarOpen(false);
  };

  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyK') {
      e.preventDefault();
      // Render the drawer right away: the next key may already belong to the search box.
      flushSync(() => setSidebarOpen(narrow));
      document.getElementById(SEARCH_ID)?.focus();
    } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyN') {
      e.preventDefault();
      void newChat();
    } else if (e.key === 'Escape' && narrow && sidebarOpen) {
      e.preventDefault();
      setSidebarOpen(false);
    }
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onShortcut(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const ready = indexLoaded && settingsLoaded && keysLoaded;
  const sidebarVisible = !narrow || sidebarOpen;

  return (
    <div className={styles.app} data-view={view}>
      {sidebarVisible && (
        <>
          {narrow && <div className={styles.scrim} onClick={() => setSidebarOpen(false)} aria-hidden="true" />}
          <div className={narrow ? styles.drawer : styles.sidebarSlot}>
            <Sidebar
              view={view}
              chats={index}
              activeId={activeId}
              settingsOpen={showSettings}
              onSelect={select}
              onNewChat={() => void newChat()}
              onOpenSettings={() => openSettings()}
            />
          </div>
        </>
      )}

      <main className={styles.main}>
        {showSettings ? (
          <div className={styles.settingsScroll}>
            <SettingsPanel
              key={settingsProvider}
              settings={settings}
              keys={keys}
              remote={remote}
              initialProvider={settingsProvider}
              onClose={() => setShowSettings(false)}
            />
          </div>
        ) : ready && chat ? (
          <ChatView
            chat={chat}
            settings={settings}
            keys={keys}
            remote={remote}
            onOpenSettings={openSettings}
            onToggleSidebar={narrow ? () => setSidebarOpen(true) : undefined}
          />
        ) : (
          <div className={styles.loading} aria-busy="true" />
        )}
      </main>
    </div>
  );
}
