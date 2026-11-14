export const MAX_IMAGES = 4;
const MAX_SIDE = 2048;
const KEEP_ORIGINAL_BYTES = 1_500_000;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
export const ACCEPT_ATTRIBUTE = ACCEPTED.join(',');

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
