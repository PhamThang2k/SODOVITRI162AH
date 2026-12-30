import { SheetGuest } from './sheetsService';

export function normalizeVi(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  // Quick bailout for huge length difference
  if (Math.abs(a.length - b.length) > 2) return 99;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > 2) return 99;
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }

  return prev[b.length];
}

function maxTypoDistance(tokenLen: number): number {
  if (tokenLen <= 2) return 0;
  if (tokenLen <= 5) return 1;
  return 2;
}

function scoreNameText(targetText: string, rawQuery: string): number {
  const queryNorm = normalizeVi(rawQuery);
  if (!queryNorm) return 1;

  const nameNorm = normalizeVi(targetText);
  if (!nameNorm) return 0;

  const nameWords = nameNorm.split(' ').filter(Boolean);
  const queryTokens = queryNorm.split(' ').filter(Boolean);
  const queryCompact = queryNorm.replace(/\s+/g, '');
  const initials = nameWords.map((w) => w[0]).join('');
  const givenName = nameWords[nameWords.length - 1] || '';

  // 1. Exact full name
  if (nameNorm === queryNorm) return 1000;

  // 2. Full name starts with query
  if (nameNorm.startsWith(queryNorm)) return 900;

  // 3. Given name (last word in Vietnamese name) exact / prefix match
  if (queryTokens.length === 1) {
    if (givenName === queryNorm) return 850;
    if (givenName.startsWith(queryNorm)) return 800;
  }

  // 4. Phrase substring match in name
  const subIdx = nameNorm.indexOf(queryNorm);
  if (subIdx !== -1) {
    const isWordBoundary = subIdx === 0 || nameNorm[subIdx - 1] === ' ';
    return isWordBoundary ? 750 - subIdx * 0.5 : 680 - subIdx * 0.5;
  }

  // 5. All query tokens match name words (exact, prefix, or fuzzy typo tolerance)
  let tokenScoreTotal = 0;
  let allMatched = true;
  let exactOrPrefixCount = 0;

  for (const token of queryTokens) {
    let bestTokenScore = 0;

    for (let i = 0; i < nameWords.length; i++) {
      const word = nameWords[i];
      if (word === token) {
        const s = 120 + (i === nameWords.length - 1 ? 25 : 0);
        if (s > bestTokenScore) bestTokenScore = s;
      } else if (word.startsWith(token)) {
        const s = 95 + (i === nameWords.length - 1 ? 15 : 0);
        if (s > bestTokenScore) bestTokenScore = s;
      } else if (token.length >= 2 && word.includes(token)) {
        if (65 > bestTokenScore) bestTokenScore = 65;
      } else {
        const allowedDist = maxTypoDistance(token.length);
        if (allowedDist > 0) {
          const dist = levenshtein(token, word);
          if (dist <= allowedDist) {
            const s = 55 - dist * 15;
            if (s > bestTokenScore) bestTokenScore = s;
          } else if (word.length > token.length) {
            const prefixDist = levenshtein(token, word.slice(0, token.length));
            if (prefixDist <= allowedDist) {
              const s = 48 - prefixDist * 15;
              if (s > bestTokenScore) bestTokenScore = s;
            }
          }
        }
      }
    }

    if (bestTokenScore === 0) {
      allMatched = false;
      break;
    }
    if (bestTokenScore >= 95) exactOrPrefixCount++;
    tokenScoreTotal += bestTokenScore;
  }

  if (allMatched && queryTokens.length > 0) {
    return 400 + tokenScoreTotal / queryTokens.length + exactOrPrefixCount * 10;
  }

  // 6. Initials match (e.g. "nvd" -> Nguyễn Văn Dũng, "pvg" -> Phan Văn Giang)
  if (queryCompact.length >= 2) {
    if (initials === queryCompact) return 380;
    if (initials.endsWith(queryCompact)) return 360;
    if (initials.includes(queryCompact)) return 330;
  }

  // 7. Partial token match when user typed multiple words
  if (queryTokens.length >= 2) {
    let matchedCount = 0;
    for (const token of queryTokens) {
      if (token.length < 2) continue;
      if (
        nameWords.some(
          (w) =>
            w.startsWith(token) ||
            (maxTypoDistance(token.length) > 0 &&
              levenshtein(token, w) <= maxTypoDistance(token.length))
        )
      ) {
        matchedCount++;
      }
    }
    if (matchedCount >= Math.ceil(queryTokens.length * 0.6)) {
      return 200 + matchedCount * 20;
    }
  }

  // 8. Whole-string fuzzy match against any single word of length >= 4
  if (queryTokens.length === 1 && queryNorm.length >= 4) {
    const allowed = maxTypoDistance(queryNorm.length);
    let bestDist = 99;
    for (const w of nameWords) {
      const d = levenshtein(queryNorm, w);
      if (d < bestDist) bestDist = d;
    }
    if (bestDist <= allowed) {
      return 180 - bestDist * 30;
    }
  }

  return 0;
}

function getScoreForGuest(guest: SheetGuest, rawQuery: string): number {
  const displayScore = scoreNameText(guest.name, rawQuery);
  const coreScore =
    guest.fullName && guest.fullName !== guest.name
      ? scoreNameText(guest.fullName, rawQuery)
      : 0;
  const titleScore = guest.title ? scoreNameText(guest.title, rawQuery) * 0.65 : 0;
  return Math.max(displayScore, coreScore, titleScore);
}

export function searchGuestsByName(
  guests: SheetGuest[],
  query: string,
  limit?: number
): SheetGuest[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return typeof limit === 'number' && limit > 0 ? guests.slice(0, limit) : guests;
  }

  const scored: { guest: SheetGuest; score: number }[] = [];
  for (const guest of guests) {
    const score = getScoreForGuest(guest, trimmed);
    if (score > 0) {
      scored.push({ guest, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.guest.name.localeCompare(b.guest.name, 'vi');
  });

  const results = scored.map((item) => item.guest);
  return typeof limit === 'number' && limit > 0 ? results.slice(0, limit) : results;
}

export interface HighlightSegment {
  text: string;
  highlight: boolean;
}

function normalizeChar(ch: string): string {
  return ch
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

export function getHighlightSegments(text: string, rawQuery: string): HighlightSegment[] {
  const queryNorm = normalizeVi(rawQuery);
  if (!queryNorm || !text) {
    return [{ text, highlight: false }];
  }

  // Build normalized string mapped back to original character indices
  const chars = Array.from(text);
  let normStr = '';
  const normIdxToOrigIdx: number[] = [];

  for (let i = 0; i < chars.length; i++) {
    const chNorm = normalizeChar(chars[i]);
    if (!chNorm) {
      // Combining mark attached to previous character
      continue;
    }
    for (let k = 0; k < chNorm.length; k++) {
      normStr += chNorm[k];
      normIdxToOrigIdx.push(i);
    }
  }

  const highlighted = new Array<boolean>(chars.length).fill(false);

  const markRange = (startNorm: number, len: number) => {
    for (let p = startNorm; p < startNorm + len; p++) {
      const origIdx = normIdxToOrigIdx[p];
      if (origIdx !== undefined) highlighted[origIdx] = true;
    }
  };

  // 1. Direct normalized phrase match
  const phraseIdx = normStr.indexOf(queryNorm);
  if (phraseIdx !== -1) {
    markRange(phraseIdx, queryNorm.length);
  } else {
    // 2. Multi-token / out-of-order match
    const tokens = queryNorm.split(' ').filter(Boolean);
    for (const token of tokens) {
      let matched = false;
      // Prefer word-boundary start match first
      let searchFrom = 0;
      while (searchFrom < normStr.length) {
        const idx = normStr.indexOf(token, searchFrom);
        if (idx === -1) break;
        const isWordStart = idx === 0 || !/[a-z0-9]/.test(normStr[idx - 1]);
        if (isWordStart) {
          markRange(idx, token.length);
          matched = true;
          searchFrom = idx + token.length;
        } else {
          searchFrom = idx + 1;
        }
      }
      if (!matched) {
        const idx = normStr.indexOf(token);
        if (idx !== -1) {
          markRange(idx, token.length);
        }
      }
    }
  }

  // Group contiguous characters with same highlight status
  const segments: HighlightSegment[] = [];
  for (let i = 0; i < chars.length; i++) {
    const isHl = highlighted[i];
    if (segments.length === 0 || segments[segments.length - 1].highlight !== isHl) {
      segments.push({ text: chars[i], highlight: isHl });
    } else {
      segments[segments.length - 1].text += chars[i];
    }
  }

  return segments;
}

