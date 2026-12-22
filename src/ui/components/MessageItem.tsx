import { memo, useEffect, useRef, useState } from 'react';
import type { ChatMessage, FileAttachment } from '../../lib/types';
import { formatDuration, formatTime } from '../../lib/format';
import { getFiles } from '../../lib/storage';
import { formatBytes, openAttachment } from '../files';
import { useImage } from '../hooks/useStorage';
import { CopyButton, Markdown } from './Markdown';
import { Icon } from './Icon';
import { ImageViewer } from './ImageViewer';
import styles from './Chat.module.css';

function Attachment({ id }: { id: string }) {
  const src = useImage(id);
  const [open, setOpen] = useState(false);
  if (!src) return <div className={styles.attachmentPlaceholder} aria-label="Loading image" />;
  return (
    <>
      <button type="button" className={styles.attachment} onClick={() => setOpen(true)} aria-label="View attached image">
        <img src={src} alt="" loading="lazy" />
      </button>
      {open && <ImageViewer src={src} onClose={() => setOpen(false)} />}
    </>
  );
}

function FileChip({ file }: { file: FileAttachment }) {
  const open = async () => {
    const data = (await getFiles([file.id]))[file.id];
    if (data) await openAttachment(data, file.mediaType);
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

/** Seconds since `since`, once the wait is long enough to wonder about. */
function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const ms = now - Date.parse(since);
  return ms >= 3_000 ? <span className={styles.elapsed}>{formatDuration(ms)}</span> : null;
}

function Reasoning({ message, thinking }: { message: ChatMessage; thinking: boolean }) {
  const [open, setOpen] = useState(false);
  const done = message.thinkingMs && message.thinkingMs >= 1_000 ? `Thought for ${formatDuration(message.thinkingMs)}` : 'Thinking';
  return (
    <div className={styles.reasoning}>
      <button type="button" className={styles.reasoningToggle} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={14} />
        {thinking ? <span className={styles.shimmer}>Thinking…</span> : done}
        {thinking && <Elapsed since={message.createdAt} />}
      </button>
      {open && <div className={styles.reasoningBody}>{message.reasoning}</div>}
    </div>
  );
}

interface Props {
  message: ChatMessage;
  /** Display names of the requested model and, if different, the one that answered. */
  modelName?: string;
  servedByName?: string;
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
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  save();
                } else if (e.key === 'Escape') {
                  // Chrome would also close the popup.
                  e.preventDefault();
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

function AssistantMessage({ message, modelName, servedByName, isLast, busy, onRegenerate }: Omit<Props, 'onEdit'>) {
  const streaming = message.status === 'streaming';
  const waiting = streaming && !message.content;

  return (
    <div className={styles.assistantRow}>
      {message.reasoning && <Reasoning message={message} thinking={waiting} />}

      {waiting && !message.reasoning && (
        <div className={styles.waiting}>
          <div className={styles.typing} aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <Elapsed since={message.createdAt} />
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
          {modelName && (
            <span className={styles.meta} title={message.servedBy ? `Answered by ${message.servedBy}` : message.model?.model}>
              {modelName}
              {servedByName && ` → ${servedByName}`}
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
