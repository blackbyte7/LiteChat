import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ApiKeys, EffortPreference, ProviderId, RemoteModels, Settings, ThemePreference } from '../../lib/types';
import { PROVIDERS } from '../../lib/types';
import {
  DEFAULT_OLLAMA_URL,
  EFFORT_LABELS,
  KEYLESS_PROVIDERS,
  LIST_ONLY_PROVIDERS,
  PROVIDER_KEY_HINTS,
  PROVIDER_KEY_URLS,
  PROVIDER_LABELS,
  effortsForProvider,
  formatTokens,
  listModels,
} from '../../lib/models';
import { normalizeUrl } from '../../lib/settings';
import {
  bytesInUse,
  fileIdsOf,
  getApiKeys,
  getChat,
  getChatIndex,
  getFiles,
  getImages,
  imageIdsOf,
  saveApiKeys,
  saveFiles,
  saveImages,
  saveSettings,
} from '../../lib/storage';
import { parseBackup, type Backup } from '../../lib/backup';
import { originPatternFor, requestHostAccess } from '../../lib/permissions';
import { send } from '../../lib/protocol';
import { download } from '../files';
import { useHostAccess } from '../hooks/useHostAccess';
import { Icon } from './Icon';
import { useToast } from './Toast';
import styles from './Settings.module.css';

interface Props {
  settings: Settings;
  keys: ApiKeys;
  remote: RemoteModels;
  onClose?: () => void;
}

type Update = (fn: (s: Settings) => Settings) => void;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

function Section({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <header>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </header>
      <div className={styles.sectionBody}>{children}</div>
    </section>
  );
}

function Field({ label, hint, htmlFor, children }: { label: string; hint?: ReactNode; htmlFor?: string; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <small>{hint}</small>}
    </div>
  );
}

function ModelListStatus({ provider, remote, ready }: { provider: ProviderId; remote: RemoteModels; ready: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const list = remote[provider];
  const refresh = async () => {
    setBusy(true);
    try {
      const { count } = await send({ type: 'refreshModels', provider });
      toast(`${PROVIDER_LABELS[provider]}: ${count} models available.`, 'success');
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={styles.modelStatus}>
      <span>
        {list
          ? `${list.models.length} models listed · updated ${new Date(list.fetchedAt).toLocaleDateString()}`
          : LIST_ONLY_PROVIDERS.includes(provider)
            ? 'Load the model list to start chatting.'
            : 'Built-in models only.'}
      </span>
      <button type="button" className="btn btn-sm" onClick={() => void refresh()} disabled={!ready || busy}>
        <Icon name="refresh" size={13} /> {busy ? 'Loading…' : list ? 'Refresh models' : 'Load models'}
      </button>
    </div>
  );
}

function AccessNotice({ provider, settings }: { provider: ProviderId; settings: Settings }) {
  const toast = useToast();
  const granted = useHostAccess(provider, settings);
  if (granted) return null;
  const pattern = originPatternFor(provider, settings);
  return (
    <div className={styles.notice}>
      <Icon name="key" size={14} />
      <span>
        LiteChat needs permission to reach <code>{pattern?.replace('/*', '')}</code>.
      </span>
      <button
        type="button"
        className="btn btn-sm"
        onClick={() => {
          // Must run synchronously inside the click to count as a user gesture.
          void requestHostAccess(provider, settings).then((ok) => !ok && toast('Permission was not granted.', 'error'));
        }}
      >
        Grant access
      </button>
    </div>
  );
}

function KeyField({ provider, saved, settings, remote }: { provider: ProviderId; saved: string; settings: Settings; remote: RemoteModels }) {
  const toast = useToast();
  const [value, setValue] = useState(saved);
  const [visible, setVisible] = useState(false);
  const [state, setState] = useState<'idle' | 'testing' | 'ok' | 'bad'>('idle');
  const id = `key-${provider}`;
  const dirty = value.trim() !== saved;
  const keyUrl = PROVIDER_KEY_URLS[provider];

  const save = async (next: string) => {
    // Re-read so saving one provider never overwrites another page's edit.
    const keys = await getApiKeys();
    await saveApiKeys({ ...keys, [provider]: next.trim() });
  };

  const test = async (access: Promise<boolean>) => {
    setState('testing');
    try {
      if (!(await access)) throw new Error(`Permission to reach ${PROVIDER_LABELS[provider]} was not granted.`);
      await send({ type: 'testKey', provider, apiKey: value });
      setState('ok');
      if (dirty) await save(value);
      toast(`${PROVIDER_LABELS[provider]} key works${dirty ? ' and was saved' : ''}.`, 'success');
      void send({ type: 'refreshModels', provider }).catch(() => undefined);
    } catch (err) {
      setState('bad');
      toast(errorText(err), 'error');
    }
  };

  return (
    <div className={styles.keyRow}>
      <label htmlFor={id} className={styles.keyLabel}>
        API key
        {saved ? <span className={`badge ${styles.badgeOk}`}>Saved</span> : <span className="badge">Not set</span>}
        {keyUrl && (
          <a href={keyUrl} target="_blank" rel="noopener noreferrer" className={styles.getKey}>
            Get a key <Icon name="external" size={12} />
          </a>
        )}
      </label>
      <div className={styles.keyInputRow}>
        <div className={styles.keyInputWrap}>
          <input
            id={id}
            className="input"
            type={visible ? 'text' : 'password'}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setState('idle');
            }}
            placeholder={PROVIDER_KEY_HINTS[provider]}
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="button"
            className={`icon-btn ${styles.reveal}`}
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Hide key' : 'Show key'}
          >
            <Icon name={visible ? 'eyeOff' : 'eye'} size={15} />
          </button>
        </div>
        <button
          type="button"
          className="btn"
          // The permission request (if any) starts synchronously inside the click.
          onClick={() => void test(requestHostAccess(provider, settings))}
          disabled={!value.trim() || state === 'testing'}
        >
          {state === 'testing' ? 'Testing…' : state === 'ok' ? <><Icon name="check" size={14} /> Works</> : 'Test'}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!dirty}
          onClick={() => {
            const access = value.trim() ? requestHostAccess(provider, settings) : Promise.resolve(true);
            void (async () => {
              await save(value);
              await access;
              toast(value.trim() ? `${PROVIDER_LABELS[provider]} key saved.` : `${PROVIDER_LABELS[provider]} key removed.`, 'success');
              if (value.trim() && LIST_ONLY_PROVIDERS.includes(provider) && !remote[provider]) {
                void send({ type: 'refreshModels', provider }).catch(() => undefined);
              }
            })();
          }}
        >
          Save
        </button>
      </div>
    </div>
  );
}

function OllamaField({ settings, update }: { settings: Settings; update: Update }) {
  const [draft, setDraft] = useState(settings.ollamaUrl);
  return (
    <Field
      label="Server URL"
      htmlFor="ollama-url"
      hint={
        <>
          Your local Ollama server. If requests are refused, start it with <code>OLLAMA_ORIGINS=chrome-extension://*</code>.
        </>
      }
    >
      <input
        id="ollama-url"
        className="input"
        value={draft}
        placeholder={DEFAULT_OLLAMA_URL}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const url = normalizeUrl(draft, DEFAULT_OLLAMA_URL);
          setDraft(url);
          if (url !== settings.ollamaUrl) update((s) => ({ ...s, ollamaUrl: url }));
        }}
        spellCheck={false}
      />
    </Field>
  );
}

function ProviderCard(props: { provider: ProviderId; settings: Settings; keys: ApiKeys; remote: RemoteModels; update: Update }) {
  const { provider, settings, keys, remote, update } = props;
  const keyless = KEYLESS_PROVIDERS.includes(provider);
  const granted = useHostAccess(provider, settings);
  return (
    <div className={styles.providerCard}>
      <h3>{PROVIDER_LABELS[provider]}</h3>
      {provider === 'ollama' && <OllamaField key={settings.ollamaUrl} settings={settings} update={update} />}
      {!keyless && (
        // Keyed by the saved value so the draft resets when the key changes elsewhere.
        <KeyField key={`${provider}:${keys[provider]}`} provider={provider} saved={keys[provider]} settings={settings} remote={remote} />
      )}
      {(keyless || keys[provider]) && <AccessNotice provider={provider} settings={settings} />}
      <ModelListStatus provider={provider} remote={remote} ready={(keyless || !!keys[provider]) && granted} />
    </div>
  );
}

function ProviderModelSettings({ provider, settings, update }: { provider: ProviderId; settings: Settings; update: Update }) {
  const ps = settings.providers[provider];
  const efforts = effortsForProvider(provider);

  const set = (patch: Partial<typeof ps>) =>
    update((s) => ({ ...s, providers: { ...s.providers, [provider]: { ...s.providers[provider], ...patch } } }));

  return (
    <div className={styles.providerCard}>
      <h3>{PROVIDER_LABELS[provider]}</h3>
      <div className={styles.grid}>
        {efforts.length > 0 && (
          <Field
            label="Reasoning effort"
            htmlFor={`effort-${provider}`}
            hint="Higher effort thinks longer and uses more tokens. Mapped to the closest level each model supports."
          >
            <select
              id={`effort-${provider}`}
              className="select"
              value={ps.effort}
              onChange={(e) => set({ effort: e.target.value as EffortPreference })}
            >
              {(['default', ...efforts] as EffortPreference[]).map((e) => (
                <option key={e} value={e}>
                  {EFFORT_LABELS[e]}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field
          label="Max output tokens"
          htmlFor={`max-${provider}`}
          hint={provider === 'anthropic' ? 'Required by Claude. Default 64,000.' : 'Leave empty for the model default.'}
        >
          <input
            id={`max-${provider}`}
            className="input"
            type="number"
            min={1}
            max={128000}
            step={1000}
            value={ps.maxOutputTokens ?? ''}
            placeholder="Model default"
            onChange={(e) => {
              const n = parseInt(e.target.value, 10);
              set({ maxOutputTokens: Number.isFinite(n) && n > 0 ? Math.min(n, 128_000) : provider === 'anthropic' ? 64_000 : null });
            }}
          />
        </Field>
      </div>
      <CustomModelsField
        key={ps.customModels.join(',')}
        provider={provider}
        saved={ps.customModels}
        onSave={(customModels) => set({ customModels })}
      />
    </div>
  );
}

function CustomModelsField({ provider, saved, onSave }: { provider: ProviderId; saved: string[]; onSave: (models: string[]) => void }) {
  const [draft, setDraft] = useState(saved.join(', '));
  return (
    <Field
      label="Custom model IDs"
      htmlFor={`custom-${provider}`}
      hint="Comma-separated. For models the provider’s list doesn’t include (previews, fine-tunes)."
    >
      <input
        id={`custom-${provider}`}
        className="input"
        value={draft}
        placeholder="model-id, another-model-id"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => onSave([...new Set(draft.split(',').map((m) => m.trim()).filter(Boolean))])}
        spellCheck={false}
      />
    </Field>
  );
}

function SystemPromptField({ saved, onSave }: { saved: string; onSave: (prompt: string) => void }) {
  const [draft, setDraft] = useState(saved);
  return (
    <Field
      label="Default system prompt"
      htmlFor="system-prompt"
      hint="Sent to every model at the start of each conversation. Individual chats can override it."
    >
      <textarea
        id="system-prompt"
        className="textarea"
        rows={4}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== saved && onSave(draft)}
        placeholder="e.g. You are a concise assistant. Prefer short answers with code examples."
      />
    </Field>
  );
}

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function SettingsPanel({ settings, keys, remote, onClose }: Props) {
  const toast = useToast();
  const [usage, setUsage] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [importing, setImporting] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void bytesInUse().then(setUsage);
  }, [settings]);

  const update: Update = (fn) => {
    void saveSettings(fn(settings)).catch((e: Error) => toast(`Could not save settings: ${e.message}`, 'error'));
  };

  const models = listModels(settings, remote);
  const defaultValue = settings.defaultModel ? `${settings.defaultModel.provider}::${settings.defaultModel.model}` : '';

  const exportAll = async () => {
    const index = await getChatIndex();
    const chats = (await Promise.all(index.map((s) => getChat(s.id)))).filter((c) => c !== null);
    const backup: Backup = {
      app: 'LiteChat',
      version: chrome.runtime.getManifest().version,
      exportedAt: new Date().toISOString(),
      chats,
      images: await getImages(chats.flatMap(imageIdsOf)),
      files: await getFiles(chats.flatMap(fileIdsOf)),
    };
    download(`litechat-export-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backup), 'application/json');
  };

  const importFile = async (file: File) => {
    setImporting(true);
    try {
      const { chats, images, files } = parseBackup(await file.text());
      if (!chats.length) throw new Error('The file contains no chats.');
      // Attachments first, so imported chats never point at missing data.
      await saveImages(images);
      await saveFiles(files);
      const { imported, skipped } = await send({ type: 'importChats', chats });
      toast(
        `Imported ${imported} chat${imported === 1 ? '' : 's'}${skipped ? ` (${skipped} already present or invalid)` : ''}.`,
        'success',
      );
      setUsage(await bytesInUse());
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setImporting(false);
    }
  };

  const clearAll = async () => {
    setConfirmClear(false);
    try {
      await send({ type: 'deleteAllChats' });
      toast('All chats deleted.', 'success');
      setUsage(await bytesInUse());
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <h1>Settings</h1>
        {onClose && (
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close settings">
            <Icon name="close" size={18} />
          </button>
        )}
      </div>

      <Section
        title="Providers"
        description={
          <>
            API keys are stored only in this browser profile (<code>chrome.storage.local</code>), are not synced, and are
            sent only to the provider they belong to. OpenRouter and Ollama ask for permission to be reached when you set
            them up.
          </>
        }
      >
        {PROVIDERS.map((p) => (
          <ProviderCard key={p} provider={p} settings={settings} keys={keys} remote={remote} update={update} />
        ))}
      </Section>

      <Section title="Models" description="Defaults for new chats and per-provider generation settings.">
        <Field label="Default model for new chats" htmlFor="default-model" hint="“Automatic” uses the first provider you have a key for.">
          <select
            id="default-model"
            className="select"
            value={defaultValue}
            onChange={(e) => {
              const [provider, model] = e.target.value.split('::') as [ProviderId, string];
              update((s) => ({ ...s, defaultModel: e.target.value ? { provider, model } : null }));
            }}
          >
            <option value="">Automatic</option>
            {PROVIDERS.map((p) => {
              const group = models.filter((m) => m.provider === p);
              if (!group.length) return null;
              return (
                <optgroup key={p} label={PROVIDER_LABELS[p]}>
                  {group.map((m) => (
                    <option key={m.model} value={`${m.provider}::${m.model}`}>
                      {m.name}
                      {m.contextWindow ? ` · ${formatTokens(m.contextWindow)}` : ''}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </Field>
        {PROVIDERS.map((p) => (
          <ProviderModelSettings key={p} provider={p} settings={settings} update={update} />
        ))}
      </Section>

      <Section title="Conversation">
        <SystemPromptField
          key={settings.systemPrompt}
          saved={settings.systemPrompt}
          onSave={(systemPrompt) => update((s) => ({ ...s, systemPrompt }))}
        />
        <label className={styles.toggle}>
          <input
            type="checkbox"
            checked={settings.sendOnEnter}
            onChange={(e) => update((s) => ({ ...s, sendOnEnter: e.target.checked }))}
          />
          <span>
            <strong>Send with Enter</strong>
            <small>Off: Enter adds a new line and Ctrl+Enter sends.</small>
          </span>
        </label>
        <label className={styles.toggle}>
          <input
            type="checkbox"
            checked={settings.showReasoning}
            onChange={(e) => update((s) => ({ ...s, showReasoning: e.target.checked }))}
          />
          <span>
            <strong>Show reasoning summaries</strong>
            <small>Request a summary of the model’s thinking and show it above the reply.</small>
          </span>
        </label>
      </Section>

      <Section title="Appearance">
        <div className={styles.segmented} role="radiogroup" aria-label="Theme">
          {THEMES.map((t) => (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={settings.theme === t.value}
              onClick={() => update((s) => ({ ...s, theme: t.value }))}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Section>

      <Section
        title="Data"
        description={usage !== null ? `Using ${(usage / 1024 / 1024).toFixed(1)} MB of local storage.` : undefined}
      >
        <div className={styles.buttons}>
          <button type="button" className="btn" onClick={() => void exportAll()}>
            <Icon name="download" size={14} /> Export all chats
          </button>
          <button type="button" className="btn" onClick={() => importRef.current?.click()} disabled={importing}>
            <Icon name="upload" size={14} /> {importing ? 'Importing…' : 'Import chats'}
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void importFile(file);
            }}
          />
          {confirmClear ? (
            <>
              <button type="button" className="btn btn-danger" onClick={() => void clearAll()}>
                Delete every chat permanently
              </button>
              <button type="button" className="btn" onClick={() => setConfirmClear(false)}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-danger" onClick={() => setConfirmClear(true)}>
              <Icon name="trash" size={14} /> Delete all chats
            </button>
          )}
        </div>
        <small className={styles.dataHint}>
          Backups are JSON files with every chat and attachment. Importing adds chats and skips ones you already have.
        </small>
      </Section>

      <p className={styles.about}>
        LiteChat {chrome.runtime.getManifest().version} · Requests go straight from your browser to each provider; there
        is no LiteChat server.
      </p>
    </div>
  );
}
