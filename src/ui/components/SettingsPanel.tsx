import { useEffect, useState, type ReactNode } from 'react';
import type { ApiKeys, EffortPreference, ProviderId, Settings, ThemePreference } from '../../lib/types';
import { PROVIDERS } from '../../lib/types';
import {
  EFFORT_LABELS,
  PROVIDER_KEY_HINTS,
  PROVIDER_KEY_URLS,
  PROVIDER_LABELS,
  defaultModelFor,
  effortsForProvider,
  formatTokens,
  listModels,
} from '../../lib/models';
import {
  bytesInUse,
  getApiKeys,
  getChat,
  getChatIndex,
  getImages,
  imageIdsOf,
  saveApiKeys,
  saveSettings,
} from '../../lib/storage';
import { send } from '../../lib/protocol';
import { download } from '../files';
import { Icon } from './Icon';
import { useToast } from './Toast';
import styles from './Settings.module.css';

interface Props {
  settings: Settings;
  keys: ApiKeys;
  onClose?: () => void;
}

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

function KeyField({ provider, saved }: { provider: ProviderId; saved: string }) {
  const toast = useToast();
  const [value, setValue] = useState(saved);
  const [visible, setVisible] = useState(false);
  const [state, setState] = useState<'idle' | 'testing' | 'ok' | 'bad'>('idle');
  const id = `key-${provider}`;
  const dirty = value.trim() !== saved;

  const save = async (next: string) => {
    // Re-read so saving one provider never overwrites another page's edit.
    const keys = await getApiKeys();
    await saveApiKeys({ ...keys, [provider]: next.trim() });
  };

  const test = async () => {
    setState('testing');
    try {
      await send({ type: 'testKey', provider, apiKey: value });
      setState('ok');
      if (dirty) {
        await save(value);
        toast(`${PROVIDER_LABELS[provider]} key works and was saved.`, 'success');
      }
    } catch (err) {
      setState('bad');
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  return (
    <div className={styles.keyRow}>
      <label htmlFor={id} className={styles.keyLabel}>
        {PROVIDER_LABELS[provider]}
        {saved ? <span className={`badge ${styles.badgeOk}`}>Saved</span> : <span className="badge">Not set</span>}
        <a href={PROVIDER_KEY_URLS[provider]} target="_blank" rel="noopener noreferrer" className={styles.getKey}>
          Get a key <Icon name="external" size={12} />
        </a>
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
        <button type="button" className="btn" onClick={() => void test()} disabled={!value.trim() || state === 'testing'}>
          {state === 'testing' ? 'Testing…' : state === 'ok' ? <><Icon name="check" size={14} /> Works</> : 'Test'}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!dirty}
          onClick={async () => {
            await save(value);
            toast(value.trim() ? `${PROVIDER_LABELS[provider]} key saved.` : `${PROVIDER_LABELS[provider]} key removed.`, 'success');
          }}
        >
          Save
        </button>
      </div>
    </div>
  );
}

function ProviderModelSettings({
  provider,
  settings,
  update,
}: {
  provider: ProviderId;
  settings: Settings;
  update: (fn: (s: Settings) => Settings) => void;
}) {
  const ps = settings.providers[provider];
  const efforts = effortsForProvider(provider);

  const set = (patch: Partial<typeof ps>) =>
    update((s) => ({ ...s, providers: { ...s.providers, [provider]: { ...s.providers[provider], ...patch } } }));

  return (
    <div className={styles.providerCard}>
      <h3>{PROVIDER_LABELS[provider]}</h3>
      <div className={styles.grid}>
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

function CustomModelsField({
  provider,
  saved,
  onSave,
}: {
  provider: ProviderId;
  saved: string[];
  onSave: (models: string[]) => void;
}) {
  const [draft, setDraft] = useState(saved.join(', '));
  return (
    <Field
      label="Custom model IDs"
      htmlFor={`custom-${provider}`}
      hint="Comma-separated. Use this for models released after this version of LiteChat."
    >
      <input
        id={`custom-${provider}`}
        className="input"
        value={draft}
        placeholder={`e.g. ${defaultModelFor(provider).model}-preview`}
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
    <Field label="System prompt" htmlFor="system-prompt" hint="Sent to every model at the start of each conversation.">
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

export function SettingsPanel({ settings, keys, onClose }: Props) {
  const toast = useToast();
  const [usage, setUsage] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    void bytesInUse().then(setUsage);
  }, [settings]);

  const update = (fn: (s: Settings) => Settings) => {
    void saveSettings(fn(settings)).catch((e: Error) => toast(`Could not save settings: ${e.message}`, 'error'));
  };

  const models = listModels(settings);
  const defaultValue = settings.defaultModel ? `${settings.defaultModel.provider}::${settings.defaultModel.model}` : '';

  const exportAll = async () => {
    const index = await getChatIndex();
    const chats = (await Promise.all(index.map((s) => getChat(s.id)))).filter((c) => c !== null);
    const images = await getImages(chats.flatMap(imageIdsOf));
    const data = { app: 'LiteChat', version: chrome.runtime.getManifest().version, exportedAt: new Date().toISOString(), chats, images };
    download(`litechat-export-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json');
  };

  const clearAll = async () => {
    setConfirmClear(false);
    try {
      await send({ type: 'deleteAllChats' });
      toast('All chats deleted.', 'success');
      setUsage(await bytesInUse());
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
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
        title="API keys"
        description={
          <>
            Keys are stored only in this browser profile (<code>chrome.storage.local</code>), are not synced, and are sent
            only to the provider they belong to.
          </>
        }
      >
        {PROVIDERS.map((p) => (
          // Keyed by the saved value so the draft resets when the key changes elsewhere.
          <KeyField key={`${p}:${keys[p]}`} provider={p} saved={keys[p]} />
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
            {PROVIDERS.map((p) => (
              <optgroup key={p} label={PROVIDER_LABELS[p]}>
                {models
                  .filter((m) => m.provider === p)
                  .map((m) => (
                    <option key={m.model} value={`${m.provider}::${m.model}`}>
                      {m.name}
                      {m.contextWindow ? ` · ${formatTokens(m.contextWindow)}` : ''}
                    </option>
                  ))}
              </optgroup>
            ))}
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
            <Icon name="download" size={14} /> Export all chats (JSON)
          </button>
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
      </Section>

      <p className={styles.about}>
        LiteChat {chrome.runtime.getManifest().version} · Requests go straight from your browser to each provider; there
        is no LiteChat server.
      </p>
    </div>
  );
}
