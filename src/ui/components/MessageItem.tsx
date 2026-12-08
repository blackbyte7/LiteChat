import { memo, useEffect, useRef, useState } from 'react';
import type { ChatMessage, FileAttachment } from '../../lib/types';
import { resolveModel } from '../../lib/models';
import { formatTime } from '../../lib/format';
import { getFiles } from '../../lib/storage';
import { formatBytes, openDataUrl } from '../files';
import { useImage } from '../hooks/useStorage';
import { CopyButton, Markdown } from './Markdown';
import { Icon } from './Icon';
import styles from './Chat.module.css';

function Attachment({ id }: { id: string }) {
  const src = useImage(id);
  if (!src) return <div className={styles.attachmentPlaceholder} aria-label="Loading image" />;
  return (
    <a href={src} target="_blank" rel="noopener noreferrer" className={styles.attachment}>
      <img src={src} alt="Attached image" loading="lazy" />
    </a>
  );
}

function FileChip({ file }: { file: FileAttachment }) {
  const open = async () => {
    const data = (await getFiles([file.id]))[file.id];
    if (data) await openDataUrl(data);
  };
  return (
    <button type="button" className={styles.fileChip} onClick={() => void open()} title={`Open ${file.name}`}>
      <Icon name="file" size={16} />
      <span className={styles.fileText}>
        <span className={styles.fileName}>{file.name}</span>
        <span className={styles.fileMeta}>
          {file.mediaType === 'application/pdf' ? 'PDF' : 'Text'} · {formatBytes(file.size)}
        </span>
      </span>
    </button>
  );
}

function Reasoning({ text, streaming }: { text: string; streaming: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.reasoning}>
      <button type="button" className={styles.reasoningToggle} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={14} />
        {streaming ? <span className={styles.shimmer}>Thinking…</span> : 'Thinking'}
      </button>
      {open && <div className={styles.reasoningBody}>{text}</div>}
    </div>
  );
}

interface Props {
  message: ChatMessage;
  isLast: boolean;
  busy: boolean;
  onEdit: (id: string, content: string) => void;
  onRegenerate: () => void;
}

function UserMessage({ message, busy, onEdit }: Pick<Props, 'message' | 'busy' | 'onEdit'>) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editing || !ref.current) return;
    const el = ref.current;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [editing]);

  const save = () => {
    if (!draft.trim() && !message.images?.length && !message.files?.length) return;
    setEditing(false);
    onEdit(message.id, draft);
  };

  return (
    <div className={styles.userRow}>
      <div className={styles.userColumn}>
        {message.images && message.images.length > 0 && (
          <div className={styles.attachments}>
            {message.images.map((id) => (
              <Attachment key={id} id={id} />
            ))}
          </div>
        )}
        {message.files && message.files.length > 0 && (
          <div className={styles.attachments}>
            {message.files.map((f) => (
              <FileChip key={f.id} file={f} />
            ))}
          </div>
        )}
        {editing ? (
          <div className={styles.editBox}>
            <textarea
              ref={ref}
              className={`textarea ${styles.editArea}`}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${e.target.scrollHeight}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  save();
                } else if (e.key === 'Escape') {
                  setEditing(false);
                }
              }}
              aria-label="Edit message"
            />
            <div className={styles.editActions}>
              <button type="button" className="btn btn-sm" onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={save} disabled={busy}>
                Save &amp; regenerate
              </button>
            </div>
          </div>
        ) : (
          message.content && <div className={styles.userBubble}>{message.content}</div>
        )}
        {!editing && (
          <div className={`${styles.actions} ${styles.actionsRight}`}>
            {message.editedAt && <span className={styles.meta}>edited</span>}
            <span className={styles.meta}>{formatTime(message.createdAt)}</span>
            {message.content && <CopyButton text={message.content} label="Copy message" />}
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setDraft(message.content);
                setEditing(true);
              }}
              disabled={busy}
              aria-label="Edit message"
              title="Edit and regenerate"
            >
              <Icon name="edit" size={14} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function AssistantMessage({ message, isLast, busy, onRegenerate }: Pick<Props, 'message' | 'isLast' | 'busy' | 'onRegenerate'>) {
  const streaming = message.status === 'streaming';
  const model = message.model ? resolveModel(message.model) : null;
  const waiting = streaming && !message.content;

  return (
    <div className={styles.assistantRow}>
      {message.reasoning && <Reasoning text={message.reasoning} streaming={streaming && !message.content} />}

      {waiting && !message.reasoning && (
        <div className={styles.typing} aria-label="Waiting for reply">
          <span />
          <span />
          <span />
        </div>
      )}

      {message.content && (
        <div className={streaming ? styles.streamingText : undefined}>
          <Markdown text={message.content} />
        </div>
      )}

      {message.status === 'error' && (
        <div className={styles.errorBox} role="alert">
          <Icon name="alert" size={16} />
          <div>
            <div>{message.error ?? 'Something went wrong.'}</div>
            {isLast && (
              <button type="button" className="btn btn-sm" onClick={onRegenerate} disabled={busy}>
                <Icon name="refresh" size={14} /> Retry
              </button>
            )}
          </div>
        </div>
      )}

      {(message.status === 'stopped' || message.status === 'interrupted') && (
        <div className={styles.notice}>
          {message.status === 'stopped' ? 'Stopped.' : 'This reply was interrupted (the browser or extension restarted).'}
        </div>
      )}
      {message.finishNote && <div className={styles.notice}>{message.finishNote}</div>}

      {!streaming && (
        <div className={styles.actions}>
          {message.content && <CopyButton text={message.content} label="Copy reply" />}
          {isLast && (
            <button
              type="button"
              className="icon-btn"
              onClick={onRegenerate}
              disabled={busy}
              aria-label="Regenerate reply"
              title="Regenerate"
            >
              <Icon name="refresh" size={14} />
            </button>
          )}
          {model && (
            <span className={styles.meta} title={message.servedBy ? `Answered by ${message.servedBy}` : model.model}>
              {model.name}
              {message.servedBy && ` → ${message.servedBy}`}
            </span>
          )}
          {message.usage && (message.usage.input > 0 || message.usage.output > 0) && (
            <span className={styles.meta} title="Input / output tokens reported by the provider">
              {message.usage.input.toLocaleString()} in · {message.usage.output.toLocaleString()} out
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export const MessageItem = memo(function MessageItem(props: Props) {
  return props.message.role === 'user' ? <UserMessage {...props} /> : <AssistantMessage {...props} />;
});
