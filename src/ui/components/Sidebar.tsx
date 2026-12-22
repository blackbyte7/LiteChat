import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChatSummary } from '../../lib/types';
import { groupLabel } from '../../lib/format';
import { resolveModel } from '../../lib/models';
import { send } from '../../lib/protocol';
import { saveDraft } from '../drafts';
import { useMessageSearch } from '../hooks/useMessageSearch';
import { Icon } from './Icon';
import { useToast } from './Toast';
import styles from './Sidebar.module.css';

/** Id of the search box, focused by the Ctrl/⌘+K shortcut. */
export const SEARCH_ID = 'chat-search';

export type View = 'popup' | 'panel' | 'tab';

interface Props {
  view: View;
  chats: ChatSummary[];
  activeId: string | null;
  settingsOpen: boolean;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onOpenSettings: () => void;
}

function ChatRow({ chat, snippet, active, onSelect }: { chat: ChatSummary; snippet?: string; active: boolean; onSelect: () => void }) {
  const toast = useToast();
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [title, setTitle] = useState(chat.title);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (renaming) inputRef.current?.select();
  }, [renaming]);

  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 3_000);
    return () => clearTimeout(t);
  }, [confirming]);

  const commitRename = async () => {
    setRenaming(false);
    if (title.trim() && title !== chat.title) {
      await send({ type: 'renameChat', chatId: chat.id, title }).catch((e: Error) => toast(e.message, 'error'));
    } else {
      setTitle(chat.title);
    }
  };

  const remove = async () => {
    try {
      await send({ type: 'deleteChat', chatId: chat.id });
      saveDraft(chat.id, '');
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  if (renaming) {
    return (
      <li className={styles.row}>
        <input
          ref={inputRef}
          className={`input ${styles.renameInput}`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => void commitRename()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void commitRename();
            if (e.key === 'Escape') {
              e.preventDefault();
              setTitle(chat.title);
              setRenaming(false);
            }
          }}
          aria-label="Chat title"
          maxLength={120}
        />
      </li>
    );
  }

  return (
    <li className={styles.row} data-active={active || undefined}>
      <button
        type="button"
        className={styles.item}
        data-snippet={snippet ? true : undefined}
        onClick={onSelect}
        onDoubleClick={() => setRenaming(true)}
        aria-current={active ? 'page' : undefined}
        title={`${chat.title}\n${resolveModel(chat.model).name}`}
      >
        <span className={styles.itemText}>
          <span className={styles.itemTitle}>{chat.title}</span>
          {snippet && <span className={styles.itemSnippet}>{snippet}</span>}
        </span>
        {chat.streaming && <span className={styles.live} aria-label="Generating" />}
      </button>
      <span className={styles.rowActions}>
        {confirming ? (
          <button type="button" className={styles.confirmDelete} onClick={() => void remove()}>
            Delete
          </button>
        ) : (
          <>
            <button type="button" className="icon-btn" onClick={() => setRenaming(true)} aria-label={`Rename ${chat.title}`} title="Rename">
              <Icon name="edit" size={13} />
            </button>
            <button type="button" className="icon-btn" onClick={() => setConfirming(true)} aria-label={`Delete ${chat.title}`} title="Delete">
              <Icon name="trash" size={13} />
            </button>
          </>
        )}
      </span>
    </li>
  );
}

export function Sidebar({ view, chats, activeId, settingsOpen, onSelect, onNewChat, onOpenSettings }: Props) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const hits = useMessageSearch(chats, q);
  const windowId = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (view !== 'popup') return;
    // Resolved up front: sidePanel.open() must run synchronously inside the click.
    chrome.windows.getCurrent().then((w) => (windowId.current = w.id), () => undefined);
  }, [view]);

  const groups = useMemo(() => {
    const visible = chats.filter((c) => c.messageCount > 0 && (!q || c.title.toLowerCase().includes(q) || hits.has(c.id)));
    const out: { label: string; chats: ChatSummary[] }[] = [];
    for (const chat of visible) {
      const label = groupLabel(chat.updatedAt);
      const group = out[out.length - 1];
      if (group?.label === label) group.chats.push(chat);
      else out.push({ label, chats: [chat] });
    }
    return out;
  }, [chats, q, hits]);

  const openSidePanel = () => {
    if (windowId.current === undefined) {
      void openTab();
      return;
    }
    chrome.sidePanel.open({ windowId: windowId.current }).then(
      () => window.close(),
      () => void openTab(),
    );
  };

  const openTab = async () => {
    await chrome.tabs.create({ url: chrome.runtime.getURL('panel.html?view=tab') });
    window.close();
  };

  return (
    <nav className={styles.sidebar} aria-label="Chats">
      <div className={styles.top}>
        <div className={styles.brand}>
          <img src="/icons/icon-32.png" alt="" width={20} height={20} />
          <span>LiteChat</span>
        </div>
        <button type="button" className={`btn btn-sm ${styles.newChat}`} onClick={onNewChat} title="New chat (Alt+N)">
          <Icon name="plus" size={14} /> New chat
        </button>
      </div>

      <label className={styles.search}>
        <Icon name="search" size={14} />
        <input
          id={SEARCH_ID}
          type="search"
          placeholder="Search chats"
          title="Search titles and messages (Ctrl+K)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search chats"
        />
      </label>

      <div className={styles.list}>
        {groups.length === 0 && (
          <p className={styles.empty}>{query ? 'No chats match your search.' : 'Your conversations will appear here.'}</p>
        )}
        {groups.map((group) => (
          <section key={group.label}>
            <h2 className={styles.groupLabel}>{group.label}</h2>
            <ul>
              {group.chats.map((chat) => (
                <ChatRow key={chat.id} chat={chat} snippet={hits.get(chat.id)} active={!settingsOpen && chat.id === activeId} onSelect={() => onSelect(chat.id)} />
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className={styles.footer}>
        <button
          type="button"
          className={styles.footerButton}
          onClick={onOpenSettings}
          aria-current={settingsOpen ? 'page' : undefined}
        >
          <Icon name="settings" size={15} /> Settings
        </button>
        {view === 'popup' && (
          <span className={styles.footerIcons}>
            <button type="button" className="icon-btn" onClick={openSidePanel} aria-label="Open in side panel" title="Open in side panel">
              <Icon name="panel" size={15} />
            </button>
            <button type="button" className="icon-btn" onClick={() => void openTab()} aria-label="Open in a new tab" title="Open in a new tab">
              <Icon name="external" size={15} />
            </button>
          </span>
        )}
      </div>
    </nav>
  );
}
