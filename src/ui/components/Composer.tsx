import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type Ref,
} from 'react';
import type { ModelInfo } from '../../lib/types';
import { estimateTokens } from '../../lib/format';
import { PROVIDER_LABELS, formatTokens } from '../../lib/models';
import { saveImages } from '../../lib/storage';
import { newId } from '../../lib/id';
import { ACCEPT_ATTRIBUTE, MAX_IMAGES, prepareImage } from '../files';
import { primeImageCache } from '../hooks/useStorage';
import { Icon } from './Icon';
import { useToast } from './Toast';
import styles from './Chat.module.css';

interface Pending {
  id: string;
  dataUrl: string;
}

export interface ComposerHandle {
  setDraft: (text: string) => void;
}

interface Props {
  ref?: Ref<ComposerHandle>;
  model: ModelInfo;
  hasKey: boolean;
  busy: boolean;
  sendOnEnter: boolean;
  onSend: (content: string, images: string[]) => Promise<boolean>;
  onStop: () => void;
  onOpenSettings: () => void;
}

const MAX_HEIGHT = 220;

export function Composer({ ref, model, hasKey, busy, sendOnEnter, onSend, onStop, onOpenSettings }: Props) {
  const [text, setText] = useState('');
  const [images, setImages] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  useImperativeHandle(ref, () => ({
    setDraft: (draft: string) => {
      setText(draft);
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        el?.focus();
        el?.setSelectionRange(draft.length, draft.length);
      });
    },
  }));

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);

  const addFiles = async (files: Iterable<File>) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (!list.length) return;
    if (!model.vision) {
      toast(`${model.name} does not accept images.`, 'error');
      return;
    }
    const room = MAX_IMAGES - images.length;
    if (list.length > room) toast(`Up to ${MAX_IMAGES} images per message.`, 'error');
    for (const file of list.slice(0, Math.max(0, room))) {
      try {
        const dataUrl = await prepareImage(file);
        setImages((prev) => (prev.length >= MAX_IMAGES ? prev : [...prev, { id: newId(), dataUrl }]));
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Could not add the image.', 'error');
      }
    }
  };

  const canSend = !busy && !sending && (text.trim() !== '' || images.length > 0);

  const submit = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      const imageMap = Object.fromEntries(images.map((i) => [i.id, i.dataUrl]));
      await saveImages(imageMap);
      images.forEach((i) => primeImageCache(i.id, i.dataUrl));
      const ok = await onSend(text, images.map((i) => i.id));
      if (ok) {
        setText('');
        setImages([]);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not send the message.', 'error');
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    const modifier = e.ctrlKey || e.metaKey;
    if ((sendOnEnter && !e.shiftKey) || (!sendOnEnter && modifier)) {
      e.preventDefault();
      void submit();
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    const files = Array.from(e.clipboardData.files);
    if (files.some((f) => f.type.startsWith('image/'))) {
      e.preventDefault();
      void addFiles(files);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void addFiles(e.dataTransfer.files);
  };

  const tokens = estimateTokens(text);

  return (
    <div className={styles.composerWrap}>
      {!hasKey && (
        <div className={styles.keyWarning}>
          <Icon name="key" size={14} />
          <span>No {PROVIDER_LABELS[model.provider]} API key yet.</span>
          <button type="button" className="btn btn-sm" onClick={onOpenSettings}>
            Add key
          </button>
        </div>
      )}
      <div
        className={styles.composer}
        data-dragging={dragging || undefined}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
        }}
        onDrop={onDrop}
      >
        {images.length > 0 && (
          <div className={styles.pendingImages}>
            {images.map((img) => (
              <div key={img.id} className={styles.pendingImage}>
                <img src={img.dataUrl} alt="Image to send" />
                <button
                  type="button"
                  className={styles.removeImage}
                  onClick={() => setImages((prev) => prev.filter((p) => p.id !== img.id))}
                  aria-label="Remove image"
                >
                  <Icon name="close" size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
        <textarea
          ref={textareaRef}
          className={styles.input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder={`Message ${model.name}…`}
          rows={1}
          aria-label="Message"
        />
        <div className={styles.composerBar}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => fileRef.current?.click()}
            disabled={!model.vision || images.length >= MAX_IMAGES}
            aria-label="Attach images"
            title={model.vision ? 'Attach images (or paste / drop them)' : `${model.name} does not accept images`}
          >
            <Icon name="paperclip" size={16} />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT_ATTRIBUTE}
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) void addFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <span className={styles.hint}>
            {tokens > 0 && (
              <span title="Rough estimate">
                ≈ {tokens.toLocaleString()} tokens
                {model.contextWindow > 0 && ` · ${formatTokens(model.contextWindow)} context`}
              </span>
            )}
            {tokens === 0 && (
              <span>
                {sendOnEnter ? (
                  <>
                    <kbd>Enter</kbd> to send · <kbd>Shift+Enter</kbd> new line
                  </>
                ) : (
                  <>
                    <kbd>Ctrl+Enter</kbd> to send
                  </>
                )}
              </span>
            )}
          </span>
          {busy ? (
            <button type="button" className={`${styles.sendButton} ${styles.stopButton}`} onClick={onStop} aria-label="Stop generating" title="Stop">
              <Icon name="stop" size={14} />
            </button>
          ) : (
            <button type="button" className={styles.sendButton} onClick={() => void submit()} disabled={!canSend} aria-label="Send message" title="Send">
              <Icon name="send" size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
