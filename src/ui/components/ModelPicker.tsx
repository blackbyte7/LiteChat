import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { ApiKeys, ModelInfo, ModelRef, ProviderId, RemoteModels, Settings } from '../../lib/types';
import { PROVIDERS } from '../../lib/types';
import { LIST_ONLY_PROVIDERS, PROVIDER_LABELS, formatTokens, listModels, resolveModel, sameModel } from '../../lib/models';
import { isConfigured } from '../../lib/settings';
import { Icon } from './Icon';
import styles from './ModelPicker.module.css';

interface Props {
  value: ModelRef;
  onChange: (model: ModelRef) => void;
  settings: Settings;
  keys: ApiKeys;
  remote: RemoteModels;
  disabled?: boolean;
  align?: 'left' | 'right';
}

/** Long lists (OpenRouter has hundreds of models) are capped until the user searches. */
const MAX_PER_GROUP = 40;

function matches(m: ModelInfo, q: string): boolean {
  return m.name.toLowerCase().includes(q) || m.model.toLowerCase().includes(q);
}

export function ModelPicker({ value, onChange, settings, keys, remote, disabled, align = 'left' }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Partial<Record<ProviderId, boolean>>>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const current = resolveModel(value, remote);
  const models = listModels(settings, remote);
  const q = query.trim().toLowerCase();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        // Chrome would also close the popup.
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey, true);
    searchRef.current?.focus();
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const options = () => Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('button[role="option"]') ?? []);

  const onListKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = options();
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length];
    next?.focus();
  };

  const pick = (m: ModelInfo) => {
    onChange({ provider: m.provider, model: m.model });
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  };

  const renderOption = (m: ModelInfo) => {
    const selected = sameModel(m, value);
    return (
      <button key={m.model} type="button" role="option" aria-selected={selected} className={styles.option} onClick={() => pick(m)}>
        <span className={styles.optionMain}>
          <span className={styles.optionName}>{m.name}</span>
          <span className={styles.optionDesc}>{m.description}</span>
        </span>
        <span className={styles.optionMeta}>
          {m.contextWindow > 0 && <span className="badge">{formatTokens(m.contextWindow)}</span>}
          {m.custom && !m.remote && <span className="badge">custom</span>}
          {selected && <Icon name="check" size={14} />}
        </span>
      </button>
    );
  };

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`Model: ${current.name}`}
        title={disabled ? 'The model can be changed when the reply is finished' : 'Choose model'}
      >
        <span className="provider-dot" data-provider={value.provider} />
        <span className={styles.triggerLabel}>{current.name}</span>
        <Icon name="chevronDown" size={14} />
      </button>

      {open && (
        <div className={styles.popover} data-align={align} onKeyDown={onListKey}>
          <label className={styles.search}>
            <Icon name="search" size={14} />
            <input
              ref={searchRef}
              type="search"
              placeholder="Search models"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  options()[0]?.focus();
                } else if (e.key === 'Enter') {
                  options()[0]?.click();
                }
              }}
              aria-label="Search models"
              aria-controls={listId}
            />
          </label>
          <div className={styles.list} role="listbox" id={listId} aria-label="Models" ref={listRef}>
            {PROVIDERS.map((provider) => {
              const all = models.filter((m) => m.provider === provider);
              const isMore = (m: ModelInfo) => m.previous || (m.remote && !LIST_ONLY_PROVIDERS.includes(provider));
              const primary = all.filter((m) => !isMore(m));
              const more = all.filter(isMore);
              const showMore = !!q || (expanded[provider] ?? more.some((m) => sameModel(m, value)));
              let visible = q ? all.filter((m) => matches(m, q)) : [...primary, ...(showMore ? more : [])];
              const hidden = Math.max(0, visible.length - MAX_PER_GROUP);
              visible = visible.slice(0, MAX_PER_GROUP);
              if (!visible.length) return null;
              return (
                <div key={provider} className={styles.group} role="group" aria-label={PROVIDER_LABELS[provider]}>
                  <div className={styles.groupLabel}>
                    <span className="provider-dot" data-provider={provider} />
                    {PROVIDER_LABELS[provider]}
                    {!isConfigured(provider, keys) && <span className={`badge ${styles.noKey}`}>No API key</span>}
                  </div>
                  {visible.map(renderOption)}
                  {hidden > 0 && <div className={styles.moreNote}>{hidden} more — refine your search</div>}
                  {!q && more.length > 0 && (
                    <button
                      type="button"
                      className={styles.moreToggle}
                      onClick={() => setExpanded((e) => ({ ...e, [provider]: !showMore }))}
                      aria-expanded={showMore}
                    >
                      <Icon name={showMore ? 'chevronDown' : 'chevronRight'} size={13} />
                      {showMore ? 'Fewer models' : `More ${PROVIDER_LABELS[provider]} models (${more.length})`}
                    </button>
                  )}
                </div>
              );
            })}
            {q && !models.some((m) => matches(m, q)) && <div className={styles.moreNote}>No models match “{query}”.</div>}
          </div>
        </div>
      )}
    </div>
  );
}
