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
import type { FileAttachment, ModelInfo } from '../../lib/types';
import { estimateTokens } from '../../lib/format';
import { formatTokens } from '../../lib/models';
import { saveFiles, saveImages } from '../../lib/storage';
import { newId } from '../../lib/id';
import { ACCEPT_ATTRIBUTE, MAX_ATTACHMENTS, attachmentKind, formatBytes, prepareFile, prepareImage } from '../files';
import { primeImageCache } from '../hooks/useStorage';
import { Icon } from './Icon';
import { useToast } from './Toast';
import styles from './Chat.module.css';

type Pending =
  | { kind: 'image'; id: string; dataUrl: string }
  | { kind: 'file'; id: string; dataUrl: string; name: string; mediaType: string; size: number };

export interface ComposerHandle {
  setDraft: (text: string) => void;
}

interface Props {
  ref?: Ref<ComposerHandle>;
  model: ModelInfo;
  /** Null when the provider is ready; otherwise what to tell the user. */
  setupHint: string | null;
  busy: boolean;
  sendOnEnter: boolean;
  onSend: (content: string, images: string[], files: FileAttachment[]) => Promise<boolean>;
  onStop: () => void;
  onOpenSettings: () => void;
}

const MAX_HEIGHT = 220;

export function Composer({ ref, model, setupHint, busy, sendOnEnter, onSend, onStop, onOpenSettings }: Props) {
  const [text, setText] = useState('');
  const [pending, setPending] = useState<Pending[]>([]);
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
    const list = Array.from(files);
    if (!list.length) return;
    let room = MAX_ATTACHMENTS - pending.length;
    for (const file of list) {
      const kind = attachmentKind(file);
      if (!kind) {
        toast(`“${file.name}” is not a supported file type (images, PDFs, text and code files).`, 'error');
        continue;
      }
      if (kind === 'image' && !model.vision) {
        toast(`${model.name} does not accept images.`, 'error');
        continue;
      }
      if (kind === 'pdf' && !model.documents) {
        toast(`${model.name} does not accept PDFs.`, 'error');
        continue;
      }
      if (room <= 0) {
        toast(`Up to ${MAX_ATTACHMENTS} attachments per message.`, 'error');
        break;
      }
      room--;
      try {
        const item: Pending =
          kind === 'image'
            ? { kind: 'image', id: newId(), dataUrl: await prepareImage(file) }
            : { kind: 'file', id: newId(), ...(await prepareFile(file, kind)) };
        setPending((prev) => (prev.length >= MAX_ATTACHMENTS ? prev : [...prev, item]));
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Could not add the file.', 'error');
      }
    }
  };

  const canSend = !busy && !sending && (text.trim() !== '' || pending.length > 0);

  const submit = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      const images = pending.filter((p) => p.kind === 'image');
      const files = pending.filter((p) => p.kind === 'file');
      await saveImages(Object.fromEntries(images.map((i) => [i.id, i.dataUrl])));
      await saveFiles(Object.fromEntries(files.map((f) => [f.id, f.dataUrl])));
      images.forEach((i) => primeImageCache(i.id, i.dataUrl));
      const ok = await onSend(
        text,
        images.map((i) => i.id),
        files.map(({ id, name, mediaType, size }) => ({ id, name, mediaType, size })),
      );
      if (ok) {
        setText('');
        setPending([]);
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
    if (files.length) {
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
      {setupHint && (
        <div className={styles.keyWarning}>
          <Icon name="key" size={14} />
          <span>{setupHint}</span>
          <button type="button" className="btn btn-sm" onClick={onOpenSettings}>
            Open settings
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
        {pending.length > 0 && (
          <div className={styles.pendingImages}>
            {pending.map((p) =>
              p.kind === 'image' ? (
                <div key={p.id} className={styles.pendingImage}>
                  <img src={p.dataUrl} alt="Image to send" />
                  <button
                    type="button"
                    className={styles.removeImage}
                    onClick={() => setPending((prev) => prev.filter((x) => x.id !== p.id))}
                    aria-label="Remove image"
                  >
                    <Icon name="close" size={12} />
                  </button>
                </div>
              ) : (
                <div key={p.id} className={styles.pendingFile} title={p.name}>
                  <Icon name="file" size={16} />
                  <span className={styles.fileText}>
                    <span className={styles.fileName}>{p.name}</span>
                    <span className={styles.fileMeta}>
                      {p.mediaType === 'application/pdf' ? 'PDF' : 'Text'} · {formatBytes(p.size)}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setPending((prev) => prev.filter((x) => x.id !== p.id))}
                    aria-label={`Remove ${p.name}`}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </div>
              ),
            )}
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
            disabled={pending.length >= MAX_ATTACHMENTS}
            aria-label="Attach files"
            title="Attach images, PDFs or text files (or paste / drop them)"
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

