// ============================================================================
// UPSHIFT PLATFORM: Exact 19-Column CSV Contract Implementation
// ============================================================================

import { Gig, GigCsvContract } from '@/types';

export const EXACT_19_COLUMNS = [
  'external_gig_id',
  'title',
  'track_id',
  'payment_amount',
  'compensation_type',
  'min_amount',
  'max_amount',
  'currency',
  'priority',
  'is_featured',
  'is_local_business',
  'posted_at',
  'origin_url',
  'short_description',
  'overview',
  'responsibilities',
  'deliverables',
  'requirements',
  'proof_spec',
] as const;

export type CsvColumnName = typeof EXACT_19_COLUMNS[number];

/**
 * Escapes a single CSV cell according to RFC-4180.
 */
function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

/**
 * Serializes a list of Gigs into the strict 19-column CSV format.
 * Order and header names are guaranteed immutable.
 */
export function exportGigsTo19ColumnCsv(gigs: Gig[]): string {
  const headerRow = EXACT_19_COLUMNS.join(',');
  const rows = gigs.map(gig => {
    return [
      escapeCsvCell(gig.external_gig_id),
      escapeCsvCell(gig.title),
      escapeCsvCell(gig.track_id || ''),
      escapeCsvCell(gig.payment_amount || ''),
      escapeCsvCell(gig.compensation_type || ''),
      escapeCsvCell(gig.min_amount ?? ''),
      escapeCsvCell(gig.max_amount ?? ''),
      escapeCsvCell(gig.currency || ''),
      escapeCsvCell(gig.priority ?? 0),
      escapeCsvCell(gig.is_featured ? 'true' : 'false'),
      escapeCsvCell(gig.is_local_business ? 'true' : 'false'),
      escapeCsvCell(gig.posted_at || ''),
      escapeCsvCell(gig.origin_url),
      escapeCsvCell(gig.short_description),
      escapeCsvCell(gig.overview),
      escapeCsvCell(gig.responsibilities || ''),
      escapeCsvCell(gig.deliverables || ''),
      escapeCsvCell(gig.requirements || ''),
      escapeCsvCell(gig.proof_spec || ''),
    ].join(',');
  });

  return [headerRow, ...rows].join('\r\n');
}

/**
 * Parses raw 19-column CSV text into GigCsvContract records.
 */
export function parse19ColumnCsv(csvText: string): GigCsvContract[] {
  const lines = csvText.split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length < 2) return [];

  // Validate header
  const header = lines[0].split(',').map(c => c.trim().replace(/^"|"$/g, ''));
  const isValidHeader = EXACT_19_COLUMNS.every((col, idx) => header[idx] === col);
  if (!isValidHeader) {
    throw new Error('CSV header does not match the mandated 19-column UpShift specification');
  }

  const results: GigCsvContract[] = [];

  for (let i = 1; i < lines.length; i++) {
    // Simple regex for CSV parsing with quotes
    const cells = lines[i].match(/(?:^|,)(?:"([^"]*(?:""[^"]*)*)"|([^,]*))/g)?.map(c => {
      let cell = c.startsWith(',') ? c.slice(1) : c;
      if (cell.startsWith('"') && cell.endsWith('"')) {
        cell = cell.slice(1, -1).replaceAll('""', '"');
      }
      return cell.trim();
    }) || [];

    if (cells.length < 19) continue;

    results.push({
      external_gig_id: cells[0],
      title: cells[1],
      track_id: (cells[2] as GigCsvContract['track_id']) || null,
      payment_amount: cells[3] || null,
      compensation_type: (cells[4] as GigCsvContract['compensation_type']) || null,
      min_amount: cells[5] ? Number(cells[5]) : null,
      max_amount: cells[6] ? Number(cells[6]) : null,
      currency: cells[7] || null,
      priority: Number(cells[8]) || 0,
      is_featured: cells[9].toLowerCase() === 'true' || cells[9] === '1',
      is_local_business: cells[10].toLowerCase() === 'true' || cells[10] === '1',
      posted_at: cells[11] || null,
      origin_url: cells[12],
      short_description: cells[13],
      overview: cells[14],
      responsibilities: cells[15] || null,
      deliverables: cells[16] || null,
      requirements: cells[17] || null,
      proof_spec: cells[18] || null,
    });
  }

  return results;
}
