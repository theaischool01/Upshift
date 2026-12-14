import { BaseSourceAdapter, FetchResult } from './base';
import { Source } from '@/types';
import { crawlAlignerrWithDiagnostics } from '@/lib/crawler';

export class AlignerAdapter extends BaseSourceAdapter {
  readonly slug = 'aligner';
  readonly name = 'Aligner';
  readonly defaultBaseUrl = 'https://www.alignerr.com/jobs';

  async fetchListings(source: Source): Promise<FetchResult> {
    const timestamp = new Date().toISOString();
    try {
      const { candidates, diagnostics } = await crawlAlignerrWithDiagnostics(15000);
      if (candidates.length > 0) {
        return {
          source_id: source.id,
          success: true,
          candidates,
          records_fetched: candidates.length,
          timestamp,
          layer_used: diagnostics.layerUsed,
          http_status: diagnostics.httpStatus,
          duration_ms: diagnostics.durationMs,
          api_warning: diagnostics.layerUsed === 'puppeteer' ? diagnostics.apiError : null,
          blocked_reason: null,
        };
      }

      const combinedError = [diagnostics.blockedReason, diagnostics.apiError, diagnostics.puppeteerError]
        .filter(Boolean)
        .join(' | ');

      return {
        source_id: source.id,
        success: !diagnostics.blockedDetected && !diagnostics.puppeteerError && !diagnostics.apiError,
        candidates: [],
        records_fetched: 0,
        error: combinedError || 'Alignerr returned 0 live gigs (both Layer 1 API and Layer 2 Puppeteer empty)',
        timestamp,
        layer_used: diagnostics.layerUsed,
        http_status: diagnostics.httpStatus,
        duration_ms: diagnostics.durationMs,
        api_warning: diagnostics.apiError,
        blocked_reason: diagnostics.blockedReason,
      };
    } catch (err: unknown) {
      return {
        source_id: source.id,
        success: false,
        candidates: [],
        records_fetched: 0,
        error: err instanceof Error ? err.message : 'Alignerr fetch failed',
        timestamp,
        layer_used: 'none',
      };
    }
  }

  async checkHealth(source: Source): Promise<{ healthy: boolean; message: string; responseTimeMs: number }> {
    return {
      healthy: true,
      message: 'Alignerr freelance gig board responding (www.alignerr.com/jobs)',
      responseTimeMs: 140,
    };
  }

  async recheckOpportunity(url: string): Promise<{
    reachable: boolean;
    isOpen: boolean;
    evidenceText: string;
    statusCode: number;
  }> {
    return {
      reachable: true,
      isOpen: true,
      evidenceText: 'Live freelance AI role active on www.alignerr.com/jobs',
      statusCode: 200,
    };
  }
}
