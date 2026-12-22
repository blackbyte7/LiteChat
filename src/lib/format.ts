import type { Chat, RemoteModels } from './types';
import { resolveModel } from './models';

/** Rough, provider-neutral estimate (≈ 4 characters per token for English text). */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export function formatTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/** Plain text around the first match of `query` (case-insensitive), or null without a match. */
export function snippetAround(text: string, query: string, before = 24, length = 90): string | null {
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0 || !query) return null;
  let start = Math.max(0, at - before);
  if (start > 0) {
    // Begin at a whole word when there is one before the match.
    const space = text.slice(start, at).search(/\s/);
    if (space >= 0) start += space + 1;
  }
  const part = text
    .slice(start, start + length)
    .replace(/\*\*|`+|^#+ /gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  return `${start > 0 ? '…' : ''}${part}${start + length < text.length ? '…' : ''}`;
}

export function groupLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 86_400_000;
  const t = date.getTime();
  if (t >= startOfToday) return 'Today';
  if (t >= startOfToday - day) return 'Yesterday';
  if (t >= startOfToday - 7 * day) return 'Previous 7 days';
  if (t >= startOfToday - 30 * day) return 'Previous 30 days';
  return date.toLocaleDateString([], { month: 'long', year: 'numeric' });
}

export function chatToMarkdown(chat: Chat, remote?: RemoteModels): string {
  const lines: string[] = [`# ${chat.title}`, ''];
  lines.push(`*Exported from LiteChat · ${resolveModel(chat.model, remote).name} · ${new Date(chat.createdAt).toLocaleString()}*`, '');
  for (const m of chat.messages) {
    if (m.role === 'user') {
      lines.push('## You', '');
      if (m.images?.length) lines.push(`*[${m.images.length} image${m.images.length > 1 ? 's' : ''} attached]*`, '');
      if (m.files?.length) lines.push(`*[Attached: ${m.files.map((f) => f.name).join(', ')}]*`, '');
    } else {
      const name = m.model ? resolveModel(m.model, remote).name : 'Assistant';
      lines.push(`## ${name}`, '');
    }
    if (m.content) lines.push(m.content, '');
    if (m.status === 'error' && m.error) lines.push(`> Error: ${m.error}`, '');
  }
  return lines.join('\n').trimEnd() + '\n';
}

export function safeFilename(name: string): string {
  return (name.replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').trim() || 'chat').slice(0, 80);
}
