import { describe, expect, it } from 'vitest';
import { glossarySlugFromHref } from '../src/utils/glossaryLinker.js';
import { GLOSSARY_SEED_ENTRIES } from '../src/data/glossarySeedEntries.js';

describe('glossarySlugFromHref', () => {
  it('reads the slug from wiki-style paths', () => {
    expect(glossarySlugFromHref('/topics/open-weight-model')).toBe('open-weight-model');
    expect(glossarySlugFromHref('/hubs/modulabs')).toBe('modulabs');
  });

  it('keeps the existing link forms', () => {
    expect(glossarySlugFromHref('#mig')).toBe('mig');
    expect(glossarySlugFromHref('mig')).toBe('mig');
    expect(glossarySlugFromHref('/yhkim?module=glossary&slug=mig')).toBe('mig');
  });

  it('leaves other URLs alone', () => {
    expect(glossarySlugFromHref('https://example.com/topics/mig')).toBeNull();
    expect(glossarySlugFromHref('mailto:a@example.com')).toBeNull();
    expect(glossarySlugFromHref('/docs/guide.html')).toBeNull();
    expect(glossarySlugFromHref('')).toBeNull();
  });

  it('resolves every internal link in the seed bodies to a seed term', () => {
    const slugs = new Set(GLOSSARY_SEED_ENTRIES.map((e) => e.slug));
    const missing = GLOSSARY_SEED_ENTRIES.flatMap((e) =>
      [...e.body.matchAll(/\]\((\/(?:topics|hubs|stories)\/[^)]*)\)/g)]
        .map((m) => glossarySlugFromHref(m[1]))
        .filter((slug) => !slugs.has(slug))
        .map((slug) => `${e.slug} -> ${slug}`),
    );
    expect(missing).toEqual([]);
  });
});
