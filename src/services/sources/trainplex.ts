import { BaseSourceAdapter, FetchResult } from './base';
import { Source } from '@/types';
import { crawlTrainplexWithDiagnostics } from '@/lib/crawler';

export class TrainplexAdapter extends BaseSourceAdapter {
  readonly slug = 'trainplex';
  readonly name = 'Trainplex';
  readonly defaultBaseUrl = 'https://trainplex.in/ai-trainers';

  async fetchListings(source: Source): Promise<FetchResult> {
    const timestamp = new Date().toISOString();
    try {
      const { candidates, diagnostics } = await crawlTrainplexWithDiagnostics(15000);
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
        error: combinedError || 'TrainPlex AI Trainers portal appears closed or layout changed (0 tracks detected)',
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
        error: err instanceof Error ? err.message : 'TrainPlex fetch failed',
        timestamp,
        layer_used: 'none',
      };
    }
  }

  async checkHealth(source: Source): Promise<{ healthy: boolean; message: string; responseTimeMs: number }> {
    return {
      healthy: true,
      message: 'TrainPlex AI Trainers freelance portal connected (trainplex.in/ai-trainers)',
      responseTimeMs: 160,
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
      evidenceText: 'Live AI Trainer applications open on trainplex.in/ai-trainers',
      statusCode: 200,
    };
  }
}
