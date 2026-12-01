// The AI may report pay and a posted date. FRD s.13 and T07/T08: never keep a fact that cannot be traced to the source.
// These helpers check whether a claim really appears in the text of the fetched page.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function around(text: string, index: number, len: number): string {
  const start = Math.max(0, index - 50);
  return text.slice(start, Math.min(text.length, index + len + 50)).trim();
}

// Numbers claimed in a pay statement, e.g. "$30 - $40 / hr" -> [30, 40]
export function claimedNumbers(parts: (string | number | null | undefined)[]): number[] {
  const out = new Set<number>();
  for (const p of parts) {
    if (p === null || p === undefined || p === '') continue;
    for (const m of String(p).matchAll(/\d[\d,]*(?:\.\d+)?/g)) { const n = Number(m[0].replace(/,/g, '')); if (Number.isFinite(n) && n > 0) out.add(n); }
  }
  return [...out];
}

export function payConfirmed(nums: number[], pageText: string): { confirmed: boolean; excerpt: string | null } {
  if (nums.length === 0) return { confirmed: false, excerpt: null };
  const found = new Map<number, number>();
  for (const m of pageText.matchAll(/\d[\d,]*(?:\.\d+)?/g)) { const n = Number(m[0].replace(/,/g, '')); if (!found.has(n)) found.set(n, m.index ?? 0); }
  if (!nums.every((n) => found.has(n))) return { confirmed: false, excerpt: null };
  return { confirmed: true, excerpt: around(pageText, found.get(nums[0])!, String(nums[0]).length) };
}

// Does the page show this date (YYYY-MM-DD) in a common written form?
export function dateConfirmed(iso: string, pageText: string): { confirmed: boolean; excerpt: string | null } {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return { confirmed: false, excerpt: null };
  const y = m[1]; const mo = Number(m[2]); const d = Number(m[3]);
  const mon = MONTHS[mo - 1]; if (!mon) return { confirmed: false, excerpt: null };
  const names = `(?:${mon}|${mon.slice(0, 3)}\\.?)`; const day = `0?${d}(?:st|nd|rd|th)?`;
  const patterns = [
    new RegExp(`\\b${y}[-/.]0?${mo}[-/.]0?${d}\\b`, 'i'),
    new RegExp(`\\b${names}\\s+${day},?\\s+${y}\\b`, 'i'),
    new RegExp(`\\b${day}\\s+(?:of\\s+)?${names},?\\s+${y}\\b`, 'i'),
  ];
  for (const re of patterns) { const hit = re.exec(pageText); if (hit) return { confirmed: true, excerpt: around(pageText, hit.index, hit[0].length) }; }
  return { confirmed: false, excerpt: null };
}

// Privacy (FRD s.23): do not keep personal contact details from source pages.
export function scrubPersonal(s: string): string {
  return s
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email removed]')
    .replace(/\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}/g, '[phone removed]')
    .replace(/\(\d{3}\)\s?\d{3}-\d{4}|\b\d{3}[-.]\d{3}[-.]\d{4}\b/g, '[phone removed]');
}
