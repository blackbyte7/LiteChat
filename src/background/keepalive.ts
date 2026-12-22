/**
 * Chrome stops an extension service worker after 30 seconds without an event or
 * an extension API call; a fetch that is still streaming does not count. Models
 * can think for minutes without sending anything worth storing, so while a reply
 * is being generated a cheap API call resets that timer. Nothing runs when idle.
 */
const INTERVAL_MS = 20_000;

let holders = 0;
let timer: ReturnType<typeof setInterval> | undefined;

export async function keepAliveWhile<T>(work: () => Promise<T>): Promise<T> {
  if (holders++ === 0) timer = setInterval(() => void chrome.runtime.getPlatformInfo(), INTERVAL_MS);
  try {
    return await work();
  } finally {
    if (--holders === 0) clearInterval(timer);
  }
}
