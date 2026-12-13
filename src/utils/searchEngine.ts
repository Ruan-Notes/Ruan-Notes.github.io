import type { FileEntry, NoteHeading, SearchHit } from '../types/vault';
import { formatNoteTitle } from './vaultLinks';

export interface SearchableNoteRecord {
  subject: string | null;
  headings: Array<Pick<NoteHeading, 'text' | 'slug'>>;
  body: string;
}

export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

const MAX_QUERY_TOKENS = 8;

export function tokenizeSearchQuery(query: string): string[] {
  const cleaned = query
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_+-]+/gu, ' ')
    .trim();
  if (!cleaned) return [];

  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const raw of cleaned.split(/\s+/)) {
    const tok = raw.replace(/^[-+]+|[-+]+$/g, '');
    if (!tok || seen.has(tok)) continue;
    seen.add(tok);
    tokens.push(tok);
    if (tokens.length >= MAX_QUERY_TOKENS) break;
  }
  return tokens;
}

function damerauLevenshteinBounded(a: string, b: string, maxDist: number): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  const dp: number[][] = Array.from({ length: la + 1 }, () => new Array<number>(lb + 1).fill(0));
  for (let i = 0; i <= la; i++) dp[i][0] = i;
  for (let j = 0; j <= lb; j++) dp[0][j] = j;

  for (let i = 1; i <= la; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }

  return dp[la][lb];
}

function splitWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9_+]+/i)
    .filter(Boolean);
}

function findBestWordMatch(
  token: string,
  words: string[]
): { kind: 'exact' | 'prefix' | 'fuzzy'; matchedWord: string; dist: number } | null {
  if (token.length === 0) return null;

  for (const w of words) {
    if (w === token) return { kind: 'exact', matchedWord: w, dist: 0 };
  }
  if (token.length >= 2) {
    for (const w of words) {
      if (w.startsWith(token) || (token.length >= 3 && w.includes(token))) {
        return { kind: 'prefix', matchedWord: w, dist: 0 };
      }
    }
  }

  if (token.length < 4) return null;
  const maxDist = token.length >= 6 ? 2 : 1;
  let best: { matchedWord: string; dist: number } | null = null;

  for (const w of words) {
    if (w.length < 3 || Math.abs(w.length - token.length) > maxDist) continue;
    // Require matching initial char or transposition across first 2 chars to keep fuzzy hits relevant
    if (w[0] !== token[0] && !(w[0] === token[1] && w[1] === token[0])) continue;
    const dist = damerauLevenshteinBounded(token, w, maxDist);
    if (dist <= maxDist && (!best || dist < best.dist)) {
      best = { matchedWord: w, dist };
      if (dist === 1) break;
    }
  }

  return best ? { kind: 'fuzzy', ...best } : null;
}

function buildBodySnippet(
  body: string,
  queryLower: string,
  matchedTerms: string[]
): { snippet: string; anchorIndex: number } {
  const bodyLower = body.toLowerCase();
  let anchorIndex = bodyLower.indexOf(queryLower);

  if (anchorIndex === -1) {
    let bestWindowPos = -1;
    let bestTermCount = 0;
    const uniqueTerms = Array.from(new Set(matchedTerms.map((t) => t.toLowerCase()))).filter(Boolean);

    for (const term of uniqueTerms) {
      let searchFrom = 0;
      let checked = 0;
      while (checked < 6) {
        const pos = bodyLower.indexOf(term, searchFrom);
        if (pos === -1) break;
        checked++;
        const windowSlice = bodyLower.slice(pos, pos + 180);
        let hitsInWindow = 0;
        for (const other of uniqueTerms) {
          if (windowSlice.includes(other)) hitsInWindow++;
        }
        if (hitsInWindow > bestTermCount || bestWindowPos === -1) {
          bestTermCount = hitsInWindow;
          bestWindowPos = pos;
        }
        searchFrom = pos + term.length;
      }
    }
    anchorIndex = Math.max(0, bestWindowPos);
  }

  const start = Math.max(0, anchorIndex - 52);
  const end = Math.min(body.length, anchorIndex + 128);
  const rawSnippet = body.slice(start, end).replace(/\s+/g, ' ').trim();
  return {
    snippet: `${start > 0 ? '...' : ''}${rawSnippet}${end < body.length ? '...' : ''}`,
    anchorIndex,
  };
}

export function searchVaultRecords(options: {
  entries: FileEntry[];
  getRecord: (path: string) => SearchableNoteRecord | undefined;
  query: string;
  limit?: number;
}): SearchHit[] {
  const { entries, getRecord, query, limit = 60 } = options;
  const trimmed = query.trim();
  if (!trimmed) return [];

  const qLower = trimmed.toLowerCase();
  const tokens = tokenizeSearchQuery(trimmed);
  if (tokens.length === 0) return [];

  const scored: Array<SearchHit & { _score: number }> = [];

  for (const entry of entries) {
    const parts = entry.path.split('/');
    const subject = parts.length > 1 ? parts[0] : null;
    const displayTitle = formatNoteTitle(entry.name);
    const titleLower = `${displayTitle} ${entry.path}`.toLowerCase();
    const titleWords = splitWords(`${displayTitle} ${subject || ''}`);

    const record = getRecord(entry.path);
    const headings = record?.headings ?? [];
    const body = record?.body ?? '';
    const bodyLower = body.toLowerCase();
    const bodyWords = body ? Array.from(new Set(splitWords(body))) : [];

    let score = 0;
    const matchedTokenSet = new Set<string>();
    const highlightTerms = new Set<string>(tokens);

    // 1. Direct phrase match bonuses
    const titlePhraseMatch = titleLower.includes(qLower);
    if (titlePhraseMatch) {
      score += 140;
    }

    let bestHeading: { text: string; slug: string; score: number; matchedCount: number } | null = null;
    for (const h of headings) {
      const hLower = h.text.toLowerCase();
      const hWords = splitWords(h.text);
      let hScore = hLower.includes(qLower) ? 110 : 0;
      let hMatchedCount = 0;

      for (const tok of tokens) {
        const m = findBestWordMatch(tok, hWords);
        if (m) {
          hMatchedCount++;
          hScore += m.kind === 'exact' ? 50 : m.kind === 'prefix' ? 35 : 20;
          highlightTerms.add(m.matchedWord);
        }
      }
      if (
        hScore > 0 &&
        (!bestHeading ||
          hMatchedCount > bestHeading.matchedCount ||
          (hMatchedCount === bestHeading.matchedCount && hScore > bestHeading.score))
      ) {
        bestHeading = { text: h.text, slug: h.slug, score: hScore, matchedCount: hMatchedCount };
      }
    }

    const bodyPhraseMatch = Boolean(body && bodyLower.includes(qLower));
    if (bodyPhraseMatch) {
      score += 55;
    }

    // 2. Per-token matching across title, headings, and body
    let hasBodyMatch = bodyPhraseMatch;
    let hasTitleMatch = titlePhraseMatch;
    let bodyMatchedCount = 0;
    const bodyMatchedTerms: string[] = [];

    for (const tok of tokens) {
      let tokenMatched = false;

      const tMatch = findBestWordMatch(tok, titleWords);
      if (tMatch) {
        tokenMatched = true;
        hasTitleMatch = true;
        score += tMatch.kind === 'exact' ? 64 : tMatch.kind === 'prefix' ? 44 : 26;
        highlightTerms.add(tMatch.matchedWord);
      }

      if (bestHeading) {
        const hMatch = findBestWordMatch(tok, splitWords(bestHeading.text));
        if (hMatch) {
          tokenMatched = true;
          score += hMatch.kind === 'exact' ? 42 : hMatch.kind === 'prefix' ? 30 : 18;
          highlightTerms.add(hMatch.matchedWord);
        }
      }

      if (bodyWords.length > 0) {
        if (bodyLower.includes(tok)) {
          tokenMatched = true;
          hasBodyMatch = true;
          bodyMatchedCount++;
          bodyMatchedTerms.push(tok);
          score += 22;
        } else {
          const bMatch = findBestWordMatch(tok, bodyWords);
          if (bMatch) {
            tokenMatched = true;
            hasBodyMatch = true;
            bodyMatchedCount++;
            bodyMatchedTerms.push(bMatch.matchedWord);
            score += bMatch.kind === 'exact' ? 22 : bMatch.kind === 'prefix' ? 15 : 10;
            highlightTerms.add(bMatch.matchedWord);
          }
        }
      }

      if (tokenMatched) {
        matchedTokenSet.add(tok);
      }
    }

    // Require strong coverage for multi-word queries so partial noise doesn't flood results
    if (matchedTokenSet.size === 0) continue;
    if (tokens.length >= 2 && matchedTokenSet.size < Math.min(tokens.length, 2) && !titlePhraseMatch && !bodyPhraseMatch) {
      continue;
    }

    if (matchedTokenSet.size === tokens.length) {
      score += 85;
    }

    // Proximity cluster bonus when multiple tokens appear close together in the body
    let clusteredBodySnippet: string | null = null;
    if (body && hasBodyMatch) {
      const cluster = buildBodySnippet(body, qLower, Array.from(highlightTerms));
      clusteredBodySnippet = cluster.snippet;
      if (tokens.length >= 2 && bodyMatchedTerms.length >= 2) {
        const windowLower = bodyLower.slice(
          Math.max(0, cluster.anchorIndex - 20),
          Math.min(bodyLower.length, cluster.anchorIndex + 140)
        );
        const termsNear = bodyMatchedTerms.filter((t) => windowLower.includes(t.toLowerCase())).length;
        if (termsNear >= tokens.length) {
          score += 75;
        } else if (termsNear >= 2) {
          score += 35;
        }
      }
    }

    let matchType: SearchHit['matchType'] = 'content';
    let snippet = entry.path;
    let headingSlug: string | undefined;

    const headingCoversQuery =
      Boolean(bestHeading) &&
      (bestHeading!.matchedCount >= tokens.length || bestHeading!.matchedCount >= bodyMatchedCount);

    if (bestHeading && bestHeading.score >= 45 && headingCoversQuery && !titlePhraseMatch) {
      matchType = 'heading';
      snippet = bestHeading.text;
      headingSlug = bestHeading.slug;
    } else if (body && hasBodyMatch && clusteredBodySnippet) {
      matchType = hasTitleMatch && titlePhraseMatch ? 'title' : bestHeading && headingCoversQuery ? 'heading' : 'content';
      if (bestHeading) {
        headingSlug = bestHeading.slug;
      }
      snippet = clusteredBodySnippet;
    } else if (hasTitleMatch) {
      matchType = 'title';
      snippet = entry.path;
    } else if (bestHeading) {
      matchType = 'heading';
      snippet = bestHeading.text;
      headingSlug = bestHeading.slug;
    }

    scored.push({
      path: entry.path,
      name: entry.name,
      subject: record?.subject ?? subject,
      matchType,
      snippet,
      headingSlug,
      matchedTerms: Array.from(highlightTerms).slice(0, 12),
      score,
      _score: score,
    });
  }

  scored.sort((a, b) => {
    if (b._score !== a._score) return b._score - a._score;
    return a.path.localeCompare(b.path, undefined, { numeric: true });
  });

  return scored.slice(0, limit).map(({ _score, ...hit }) => hit);
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function splitHighlightSegments(text: string, terms?: string[]): HighlightSegment[] {
  if (!text) return [];
  const cleaned = Array.from(
    new Set(
      (terms ?? [])
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  if (cleaned.length === 0) {
    return [{ text, highlighted: false }];
  }

  const pattern = new RegExp(`(${cleaned.map(escapeRegExp).join('|')})`, 'gi');
  const parts = text.split(pattern);
  const out: HighlightSegment[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    out.push({
      text: part,
      highlighted: i % 2 === 1,
    });
  }

  return out;
}
