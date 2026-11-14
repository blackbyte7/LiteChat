import type { Chat } from './types';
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

export function chatToMarkdown(chat: Chat): string {
  const lines: string[] = [`# ${chat.title}`, ''];
  lines.push(`*Exported from LiteChat · ${resolveModel(chat.model).name} · ${new Date(chat.createdAt).toLocaleString()}*`, '');
  for (const m of chat.messages) {
    if (m.role === 'user') {
      lines.push('## You', '');
      if (m.images?.length) lines.push(`*[${m.images.length} image${m.images.length > 1 ? 's' : ''} attached]*`, '');
    } else {
      const name = m.model ? resolveModel(m.model).name : 'Assistant';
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
