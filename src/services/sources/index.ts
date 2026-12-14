// ============================================================================
// UPSHIFT PLATFORM: Source Registry & Multi-Source Fetching Engine
// ============================================================================

import { BaseSourceAdapter, FetchResult } from './base';
import { Micro1Adapter } from './micro1';
import { MercorAdapter } from './mercor';
import { AlignerAdapter } from './aligner';
import { TrainplexAdapter } from './trainplex';
import { TuringAdapter } from './turing';
import { GoogleSheetsAdapter } from './google_sheets';
import { createExtendedSourceAdapters } from './extended';
import { Source } from '@/types';

class SourceRegistry {
  private adapters: Map<string, BaseSourceAdapter> = new Map();

  constructor() {
    this.register(new Micro1Adapter());
    this.register(new MercorAdapter());
    this.register(new AlignerAdapter());
    this.register(new TrainplexAdapter());
    this.register(new TuringAdapter());
    this.register(new GoogleSheetsAdapter());
    for (const extAdapter of createExtendedSourceAdapters()) {
      this.register(extAdapter);
    }
  }

  register(adapter: BaseSourceAdapter) {
    this.adapters.set(adapter.slug, adapter);
  }

  getAdapter(slug: string): BaseSourceAdapter | undefined {
    return this.adapters.get(slug);
  }

  getAllAdapters(): BaseSourceAdapter[] {
    return Array.from(this.adapters.values());
  }

  /**
   * Fetches gigs across all enabled sources independently.
   * If any individual source fails, it logs the error and continues with remaining sources.
   */
  async runMultiSourceDiscovery(sources: Source[]): Promise<{
    results: FetchResult[];
    totalFetched: number;
    failures: { sourceName: string; error: string }[];
  }> {
    const results: FetchResult[] = [];
    const failures: { sourceName: string; error: string }[] = [];
    let totalFetched = 0;

    for (const source of sources) {
      if (!source.enabled) {
        continue;
      }

      const adapter = this.getAdapter(source.slug);
      if (!adapter) {
        failures.push({
          sourceName: source.name,
          error: `No adapter found for source slug "${source.slug}"`,
        });
        continue;
      }

      try {
        const result = await adapter.fetchListings(source);
        results.push(result);
        if (result.success) {
          totalFetched += result.records_fetched;
        } else {
          failures.push({
            sourceName: source.name,
            error: result.error || 'Fetch returned failure status',
          });
        }
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : 'Unknown source error';
        failures.push({ sourceName: source.name, error: errorMsg });
      }
    }

    return { results, totalFetched, failures };
  }
}

export const sourceRegistry = new SourceRegistry();
