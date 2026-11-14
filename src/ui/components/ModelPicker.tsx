import { useEffect, useId, useRef, useState } from 'react';
import type { ApiKeys, ModelRef, Settings } from '../../lib/types';
import { PROVIDERS } from '../../lib/types';
import { PROVIDER_LABELS, formatTokens, listModels, resolveModel, sameModel } from '../../lib/models';
import { Icon } from './Icon';
import styles from './ModelPicker.module.css';

interface Props {
  value: ModelRef;
  onChange: (model: ModelRef) => void;
  settings: Settings;
  keys: ApiKeys;
  disabled?: boolean;
  align?: 'left' | 'right';
}

export function ModelPicker({ value, onChange, settings, keys, disabled, align = 'left' }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const current = resolveModel(value);
  const models = listModels(settings);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey, true);
    // Focus the selected option so arrow keys and Enter work immediately.
    const selected = listRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    (selected ?? listRef.current?.querySelector<HTMLButtonElement>('button'))?.focus();
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const options = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('button[role="option"]') ?? []);
    const i = options.indexOf(document.activeElement as HTMLButtonElement);
    const next = options[(i + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length];
    next?.focus();
  };

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        type="button"
        className={styles.trigger}
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        title={disabled ? 'The model can be changed when the reply is finished' : 'Choose model'}
      >
        <span className={styles.dot} data-provider={value.provider} />
        <span className={styles.triggerLabel}>{current.name}</span>
        <Icon name="chevronDown" size={14} />
      </button>

      {open && (
        <div
          className={styles.popover}
          data-align={align}
          role="listbox"
          id={listId}
          aria-label="Models"
          ref={listRef}
          onKeyDown={onListKey}
        >
          {PROVIDERS.map((provider) => {
            const group = models.filter((m) => m.provider === provider);
            if (!group.length) return null;
            return (
              <div key={provider} className={styles.group} role="group" aria-label={PROVIDER_LABELS[provider]}>
                <div className={styles.groupLabel}>
                  <span className={styles.dot} data-provider={provider} />
                  {PROVIDER_LABELS[provider]}
                  {!keys[provider] && <span className={`badge ${styles.noKey}`}>No API key</span>}
                </div>
                {group.map((m) => {
                  const selected = sameModel(m, value);
                  return (
                    <button
                      key={m.model}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={styles.option}
                      onClick={() => {
                        onChange({ provider: m.provider, model: m.model });
                        setOpen(false);
                      }}
                    >
                      <span className={styles.optionMain}>
                        <span className={styles.optionName}>{m.name}</span>
                        <span className={styles.optionDesc}>{m.description}</span>
                      </span>
                      <span className={styles.optionMeta}>
                        {m.contextWindow > 0 && <span className="badge">{formatTokens(m.contextWindow)}</span>}
                        {m.custom && <span className="badge">custom</span>}
                        {selected && <Icon name="check" size={14} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
