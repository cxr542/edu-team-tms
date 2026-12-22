/**
 * Glossary Term Auto-linker & Keyword Resolution
 */

import { escapeHtml } from './safeMarkdown.js';

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const ASCII_WORD_CHAR = /[A-Za-z0-9]/;

/**
 * Regex source for one keyword. Where the keyword starts/ends with an ASCII letter or digit,
 * the neighbouring character must not be one, so "VM" does not match inside "VMware".
 * Korean edges stay open so particles (e.g. "가상화를", "VM이") still link.
 */
function keywordPattern(keyword) {
  const before = ASCII_WORD_CHAR.test(keyword[0]) ? '(?<![A-Za-z0-9])' : '';
  const after = ASCII_WORD_CHAR.test(keyword[keyword.length - 1]) ? '(?![A-Za-z0-9])' : '';
  return `${before}${escapeRegExp(keyword)}${after}`;
}

const STOP_ACRONYMS = ['AI', 'IT', 'UI', 'UX', 'TOP', 'ALL', 'THE', 'AND'];

/** First letters of each word, upper-cased: "VMware vSphere Foundation" -> "VVF". */
function initialsOf(text) {
  return String(text || '')
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
}

/**
 * Builds candidate keywords from existing glossary terms, excluding currentSlug.
 * Sorted by length descending so longer compound phrases match first.
 */
export function buildGlossaryKeywords(terms, currentSlug) {
  if (!Array.isArray(terms) || terms.length === 0) return [];
  const keywordMap = [];
  const seenKeywords = new Set();

  for (const term of terms) {
    if (!term || !term.slug) continue;
    if (term.slug === currentSlug) continue;

    const candidates = new Set();
    if (term.title) {
      const fullTitle = term.title.trim();
      candidates.add(fullTitle);

      // Parentheses handling: e.g. "Streaming Multiprocessor (SM)" or "MIG (Multi-Instance GPU)"
      const parenMatch = fullTitle.match(/^(.*?)\s*\((.*?)\)$/);
      if (parenMatch) {
        const outer = parenMatch[1].trim();
        const inner = parenMatch[2].trim();
        if (outer.length >= 2) candidates.add(outer);
        if (inner.length >= 2) candidates.add(inner);
        if (outer.length >= 2 && inner.length >= 2) {
          candidates.add(`${outer}(${inner})`);
          candidates.add(`${inner}(${outer})`);
          candidates.add(`${inner} (${outer})`);
        }
      }

      // An acronym inside the outer part counts only when it abbreviates the parenthesised
      // expansion: "VMware VVF (VMware vSphere Foundation)" -> VVF. Other capitalised words in a
      // title (GPU in "MIG (Multi-Instance GPU)", CLI in "Antigravity CLI") are not this term.
      if (parenMatch) {
        const expansionInitials = initialsOf(parenMatch[2]);
        const acronyms = parenMatch[1].match(/\b[A-Z]{2,6}\b/g) || [];
        acronyms.forEach((acr) => {
          if (acr === expansionInitials && !STOP_ACRONYMS.includes(acr)) candidates.add(acr);
        });
      }

      if (fullTitle.includes('SnS')) {
        candidates.add('S&S');
        candidates.add('Software Subscription and Support');
      }
    }

    for (const cand of candidates) {
      const lower = cand.toLowerCase();
      if (cand.length < 2) continue;
      // Skip generic words that shouldn't auto-link accidentally
      if (['ai', 'it', 'ui', 'ux', 'top', 'all', 'the', 'and', 'lab', '기본', '전체'].includes(lower)) continue;
      if (seenKeywords.has(lower)) continue;
      seenKeywords.add(lower);
      keywordMap.push({
        keyword: cand,
        slug: term.slug,
        title: term.title,
      });
    }
  }

  keywordMap.sort((a, b) => b.keyword.length - a.keyword.length);
  return keywordMap;
}

/**
 * Parses an HTML string and wraps unlinked glossary keywords with <a class="glossary-inline-link">.
 * Preserves text inside <a>, <code>, <pre>, <script>, <style>, and <h1> tags.
 */
export function autoLinkGlossaryHtml(html, terms, currentSlug) {
  if (!html || !terms || terms.length === 0) return html;
  const keywords = buildGlossaryKeywords(terms, currentSlug);
  if (keywords.length === 0) return html;

  const pattern = new RegExp(keywords.map((k) => keywordPattern(k.keyword)).join('|'), 'g');
  const matchMap = new Map();
  keywords.forEach((k) => matchMap.set(k.keyword.toLowerCase(), k));

  // Split into tags and text tokens
  const parts = html.split(/(<[^>]+>)/g);
  let insideProtected = 0;
  const openTagRegex = /^<(a|code|pre|script|style|h1)\b/i;
  const closeTagRegex = /^<\/(a|code|pre|script|style|h1)>/i;

  const result = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (i % 2 === 1) {
      // HTML tag
      if (openTagRegex.test(part) && !part.endsWith('/>')) {
        insideProtected++;
      } else if (closeTagRegex.test(part)) {
        insideProtected = Math.max(0, insideProtected - 1);
      }
      result.push(part);
    } else {
      // Text node
      if (insideProtected > 0 || !part) {
        result.push(part);
      } else {
        const replaced = part.replace(pattern, (matched) => {
          const item = matchMap.get(matched.toLowerCase());
          if (!item) return matched;
          const slug = escapeHtml(item.slug);
          return `<a href="#${slug}" class="glossary-inline-link" data-glossary-slug="${slug}" title="${escapeHtml(item.title)} 바로가기">${matched}</a>`;
        });
        result.push(replaced);
      }
    }
  }

  return result.join('');
}

/**
 * 본문 링크의 href에서 용어 slug를 읽는다. 용어 링크가 아니면 null.
 * 지원: `/topics|hubs|stories/slug`(Wiki 경로), `#slug`, `slug`, `?slug=`.
 */
export function glossarySlugFromHref(href) {
  const value = String(href ?? '').trim();
  if (!value || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) return null;
  if (value.startsWith('#')) return value.slice(1) || null;
  const query = value.match(/[?&]slug=([^&#]+)/);
  if (query) return query[1];
  const wikiPath = value.match(/^\/(?:topics|hubs|stories)\/([^/?#]+)\/?(?:[?#].*)?$/);
  if (wikiPath) return wikiPath[1];
  return value.includes('/') ? null : value;
}
