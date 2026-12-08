import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ApiKeys, Chat, ModelRef, RemoteModels, Settings } from '../../lib/types';
import { PROVIDER_LABELS, resolveModel } from '../../lib/models';
import { isConfigured } from '../../lib/settings';
import { useHostAccess } from '../hooks/useHostAccess';
import { chatToMarkdown, safeFilename } from '../../lib/format';
import { send } from '../../lib/protocol';
import { download } from '../files';
import { Composer, type ComposerHandle } from './Composer';
import { MessageItem } from './MessageItem';
import { ModelPicker } from './ModelPicker';
import { Icon } from './Icon';
import { useToast } from './Toast';
import styles from './Chat.module.css';

interface Props {
  chat: Chat;
  settings: Settings;
  keys: ApiKeys;
  remote: RemoteModels;
  onOpenSettings: () => void;
  onToggleSidebar?: () => void;
}

const STICK_THRESHOLD = 80;

const SUGGESTIONS = [
  { label: 'Explain a concept simply', text: 'Explain this concept like I’m new to it: ' },
  { label: 'Summarize a text', text: 'Summarize the following text in 5 bullet points:\n\n' },
  { label: 'Review code for bugs', text: 'Review this code for bugs and suggest fixes:\n\n```\n\n```' },
  { label: 'Draft an email', text: 'Draft a short, friendly email that ' },
];

function ChatInstructions({ chat, fallback, onClose }: { chat: Chat; fallback: string; onClose: () => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState(chat.systemPrompt ?? fallback);
  const save = async (systemPrompt: string | null) => {
    try {
      await send({ type: 'setChatSystemPrompt', chatId: chat.id, systemPrompt });
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };
  return (
    <div className={styles.instructionsBar}>
      <label htmlFor="chat-instructions">
        Instructions for this chat {chat.systemPrompt === undefined && '(currently the default from Settings)'}
      </label>
      <textarea
        id="chat-instructions"
        className="textarea"
        rows={3}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="e.g. Answer as a senior TypeScript reviewer. Be brief."
        autoFocus
      />
      <div className={styles.instructionsActions}>
        {chat.systemPrompt !== undefined && (
          <button type="button" className="btn btn-sm" onClick={() => void save(null)}>
            Use default
          </button>
        )}
        <button type="button" className="btn btn-sm" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-sm btn-primary" onClick={() => void save(draft)}>
          Save for this chat
        </button>
      </div>
    </div>
  );
}

export function ChatView({ chat, settings, keys, remote, onOpenSettings, onToggleSidebar }: Props) {
  const [showInstructions, setShowInstructions] = useState(false);
  const hostAccess = useHostAccess(chat.model.provider, settings);
  const toast = useToast();
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const composerRef = useRef<ComposerHandle>(null);
  const model = resolveModel(chat.model, remote);
  const label = PROVIDER_LABELS[chat.model.provider];
  const setupHint = !isConfigured(chat.model.provider, keys)
    ? `No ${label} API key yet.`
    : !hostAccess
      ? `LiteChat needs your permission to reach ${label}.`
      : null;
  const busy = chat.messages.some((m) => m.status === 'streaming');
  const last = chat.messages[chat.messages.length - 1];

  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      try {
        await fn();
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), 'error');
        return false;
      }
    },
    [toast],
  );

  // Keep the view pinned to the bottom while streaming, unless the user scrolled up.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [chat.messages.length, last?.content, last?.reasoning, last?.status]);

  useEffect(() => {
    stickRef.current = true;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.id]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD;
  };

  const onEdit = useCallback(
    (messageId: string, content: string) => void run(() => send({ type: 'editAndResend', chatId: chat.id, messageId, content })),
    [chat.id, run],
  );
  const onRegenerate = useCallback(() => void run(() => send({ type: 'regenerate', chatId: chat.id })), [chat.id, run]);

  const setModel = (next: ModelRef) => void run(() => send({ type: 'setChatModel', chatId: chat.id, model: next }));

  const insertSuggestion = (text: string) => composerRef.current?.setDraft(text);

  return (
    <section className={styles.chat} aria-label={chat.title}>
      <header className={styles.header}>
        {onToggleSidebar && (
          <button type="button" className="icon-btn" onClick={onToggleSidebar} aria-label="Show chats">
            <Icon name="menu" size={18} />
          </button>
        )}
        <ModelPicker value={chat.model} onChange={setModel} settings={settings} keys={keys} remote={remote} disabled={busy} />
        <h1 className={styles.title} title={chat.title}>
          {chat.messages.length ? chat.title : ''}
        </h1>
        <button
          type="button"
          className={`icon-btn ${chat.systemPrompt !== undefined ? styles.iconActive : ''}`}
          onClick={() => setShowInstructions((v) => !v)}
          aria-label="Instructions for this chat"
          aria-expanded={showInstructions}
          title={chat.systemPrompt !== undefined ? 'This chat has its own instructions' : 'Set instructions for this chat'}
        >
          <Icon name="instructions" size={16} />
        </button>
        {chat.messages.length > 0 && (
          <button
            type="button"
            className="icon-btn"
            onClick={() => download(`${safeFilename(chat.title)}.md`, chatToMarkdown(chat), 'text/markdown')}
            aria-label="Export chat as Markdown"
            title="Export as Markdown"
          >
            <Icon name="download" size={16} />
          </button>
        )}
      </header>

      {showInstructions && (
        <ChatInstructions key={chat.id} chat={chat} fallback={settings.systemPrompt} onClose={() => setShowInstructions(false)} />
      )}

      <div className={styles.scroll} ref={scrollRef} onScroll={onScroll}>
        <div className={styles.thread}>
          {chat.messages.length === 0 ? (
            <div className={styles.welcome}>
              <div className={styles.welcomeIcon}>
                <Icon name="sparkle" size={22} />
              </div>
              <h2>How can I help?</h2>
              <p>
                Chatting with <strong>{model.name}</strong>. Switch models any time from the menu above.
              </p>
              <div className={styles.suggestions}>
                {SUGGESTIONS.map((s) => (
                  <button key={s.label} type="button" className={styles.suggestion} onClick={() => insertSuggestion(s.text)}>
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            chat.messages.map((m, i) => (
              <MessageItem
                key={m.id}
                message={m}
                isLast={i === chat.messages.length - 1}
                busy={busy}
                onEdit={onEdit}
                onRegenerate={onRegenerate}
              />
            ))
          )}
        </div>
      </div>

      <Composer
        key={chat.id}
        ref={composerRef}
        model={model}
        setupHint={setupHint}
        busy={busy}
        sendOnEnter={settings.sendOnEnter}
        onSend={(content, images, files) => run(() => send({ type: 'sendMessage', chatId: chat.id, content, images, files }))}
        onStop={() => void run(() => send({ type: 'stop', chatId: chat.id }))}
        onOpenSettings={onOpenSettings}
      />
    </section>
  );
}
