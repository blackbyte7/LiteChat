import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDrafts, getDraft, saveDraft } from './drafts';
import { remarkImagesToLinks } from './remarkImages';

describe('remarkImagesToLinks', () => {
  const run = (children: object[]) => {
    const tree = { type: 'root', children };
    remarkImagesToLinks()(tree as never);
    return tree.children;
  };

  it('replaces images with links, so nothing is loaded', () => {
    expect(run([{ type: 'image', url: 'https://evil.example/?q=secret', alt: 'chart' }])).toEqual([
      { type: 'link', url: 'https://evil.example/?q=secret', alt: 'chart', children: [{ type: 'text', value: 'Image: chart' }] },
    ]);
  });

  it('does not nest links', () => {
    const [link] = run([{ type: 'link', url: 'https://a.example', children: [{ type: 'image', url: 'https://b.example/x.png' }] }]);
    expect(link).toMatchObject({ type: 'link', children: [{ type: 'text', value: 'Image: https://b.example/x.png' }] });
  });
});

describe('drafts', () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => items.set(k, v),
      removeItem: (k: string) => items.delete(k),
    });
  });

  it('keeps text per chat and forgets it when emptied', () => {
    saveDraft('a', 'one');
    saveDraft('b', 'two');
    saveDraft('a', '');
    expect([getDraft('a'), getDraft('b')]).toEqual(['', 'two']);
    clearDrafts();
    expect(getDraft('b')).toBe('');
  });

  it('drops the oldest drafts beyond the limit', () => {
    for (let i = 0; i < 40; i++) saveDraft(String(i), 'x');
    expect(getDraft('0')).toBe('');
    expect(getDraft('39')).toBe('x');
  });
});
