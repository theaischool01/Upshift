// ============================================================================
// UPSHIFT PLATFORM: Source Adapter Interface & Base Class
// ============================================================================

import { Source, RawListing, GigCsvContract } from '@/types';

export interface SourceCandidate {
  external_gig_id: string;
  title: string;
  origin_url: string;
  raw_html: string;
  source_data?: Record<string, unknown>;
}

export interface FetchResult {
  source_id: string;
  success: boolean;
  candidates: SourceCandidate[];
  records_fetched: number;
  error?: string;
  timestamp: string;
  layer_used?: 'api' | 'puppeteer' | 'html' | 'csv' | 'none';
  http_status?: number | null;
  duration_ms?: number;
  api_warning?: string | null;
  blocked_reason?: string | null;
}

export abstract class BaseSourceAdapter {
  abstract readonly slug: string;
  abstract readonly name: string;
  abstract readonly defaultBaseUrl: string;

  /**
   * Performs discovery and fetch of new listings from the external source.
   * Never bypasses authentication, CAPTCHA, or robots.txt.
   */
  abstract fetchListings(source: Source): Promise<FetchResult>;

  /**
   * Health check to test reachability through permitted access method.
   */
  abstract checkHealth(source: Source): Promise<{ healthy: boolean; message: string; responseTimeMs: number }>;

  /**
   * Recheck an individual opportunity URL for Stage 2 & pre-publish verification.
   */
  abstract recheckOpportunity(url: string): Promise<{
    reachable: boolean;
    isOpen: boolean;
    evidenceText: string;
    statusCode: number;
  }>;
}
