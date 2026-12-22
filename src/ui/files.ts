export const MAX_ATTACHMENTS = 6;
const MAX_SIDE = 2048;
const KEEP_ORIGINAL_BYTES = 1_500_000;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MAX_TEXT_BYTES = 1024 * 1024;

/** Text and code files are sent inline as text, so any model can read them. */
const TEXT_EXTENSIONS = [
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'jsonl', 'xml', 'yaml', 'yml', 'toml', 'ini', 'log', 'html', 'css',
  'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'c', 'h', 'cpp', 'hpp', 'cs', 'php',
  'swift', 'sh', 'ps1', 'sql', 'vue', 'svelte', 'lua', 'r', 'scala', 'dart', 'tex',
];

export const ACCEPT_ATTRIBUTE = [...ACCEPTED, 'application/pdf', '.pdf', ...TEXT_EXTENSIONS.map((e) => '.' + e)].join(',');

export type AttachmentKind = 'image' | 'pdf' | 'text';

export function attachmentKind(file: File): AttachmentKind | null {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return 'pdf';
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (file.type.startsWith('text/') || TEXT_EXTENSIONS.includes(ext)) return 'text';
  return null;
}

export interface PreparedFile {
  dataUrl: string;
  name: string;
  mediaType: string;
  size: number;
}

/** Read a PDF or text file into a data URL for storage. */
export async function prepareFile(file: File, kind: 'pdf' | 'text'): Promise<PreparedFile> {
  if (kind === 'pdf') {
    if (file.size > MAX_PDF_BYTES) throw new Error(`“${file.name}” is larger than 20 MB.`);
    const dataUrl = await readAsDataUrl(new Blob([file], { type: 'application/pdf' }));
    return { dataUrl, name: file.name, mediaType: 'application/pdf', size: file.size };
  }
  if (file.size > MAX_TEXT_BYTES) throw new Error(`“${file.name}” is larger than 1 MB of text.`);
  const dataUrl = await readAsDataUrl(new Blob([file], { type: 'text/plain;charset=utf-8' }));
  return { dataUrl, name: file.name, mediaType: file.type || 'text/plain', size: file.size };
}

export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

/**
 * Open a stored attachment in a new tab; Chrome blocks navigating to data: URLs
 * directly. A blob: URL has this extension's origin, so the type is limited to
 * PDF and plain text (an imported backup could contain anything, e.g. HTML).
 */
export async function openAttachment(dataUrl: string, mediaType: string) {
  const bytes = await (await fetch(dataUrl)).arrayBuffer();
  const type = mediaType === 'application/pdf' ? mediaType : 'text/plain;charset=utf-8';
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Prepare an image for sending: small images are kept as is, larger ones are
 * scaled to at most 2048 px on the long side (what the providers use anyway),
 * which keeps storage small.
 */
export async function prepareImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error(`“${file.name}” is not an image.`);
  if (file.size > 30 * 1024 * 1024) throw new Error(`“${file.name}” is larger than 30 MB.`);

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`“${file.name}” could not be read as an image.`);
  });
  try {
    const { width, height } = bitmap;
    const fits = Math.max(width, height) <= MAX_SIDE;
    if (fits && file.size <= KEEP_ORIGINAL_BYTES && ACCEPTED.includes(file.type)) {
      return await readAsDataUrl(file);
    }
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    const canvas = new OffscreenCanvas(Math.round(width * scale), Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available.');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const keepAlpha = file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/gif';
    const blob = await canvas.convertToBlob(keepAlpha ? { type: 'image/webp', quality: 0.9 } : { type: 'image/jpeg', quality: 0.88 });
    return await readAsDataUrl(blob);
  } finally {
    bitmap.close();
  }
}

export function download(filename: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
