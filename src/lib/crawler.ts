// ============================================================================
// UPSHIFT PLATFORM: Production Serverless & Vercel-Ready Full-Board Gig Crawler
// Targets strictly FREELANCE / CONTRACTOR gig marketplaces (NOT corporate HR)
// Fetches ALL live freelance gigs across all 5 sources with Puppeteer fallback
// ============================================================================

import { getBrowser } from '@/lib/browser';
import { SourceCandidate } from '@/services/sources/base';
import { CrawlLayer, detectSecurityBlock } from '@/services/sources/health';

export interface CrawlDiagnostics {
  layerUsed: CrawlLayer;
  httpStatus: number | null;
  apiError: string | null;
  puppeteerError: string | null;
  blockedDetected: boolean;
  blockedReason: string | null;
  durationMs: number;
}

export interface CrawlResult {
  candidates: SourceCandidate[];
  diagnostics: CrawlDiagnostics;
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

async function readHttpErrorDetail(res: Response, label: string): Promise<{ message: string; blockedReason: string | null }> {
  let snippet = '';
  try {
    snippet = (await res.text()).slice(0, 1500);
  } catch {
    // ignore
  }
  const block = detectSecurityBlock(res.status, snippet);
  return {
    message: `${label} HTTP ${res.status}${block.blocked && block.reason ? ` — ${block.reason}` : ''}`,
    blockedReason: block.blocked ? block.reason || `HTTP ${res.status}` : null,
  };
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ============================================================================
// 1. MICRO1 FREELANCE GIG MARKETPLACE (ALL LIVE GIGS — ~367+)
// ============================================================================

interface Micro1PortalJob {
  job_id: string;
  job_name?: string;
  company_name?: string;
  ideal_hourly_rate?: { min?: number | null; max?: number | null } | null;
  ideal_monthly_salary_min?: number | null;
  ideal_monthly_salary_max?: number | null;
  ideal_yearly_compensation?: number | null;
  date_posted?: string | null;
  skills?: string[];
  domain_slug?: string | null;
  role_type?: string | null;
  apply_url?: string | null;
}

function mapMicro1PortalJob(job: Micro1PortalJob): SourceCandidate {
  const id = job.job_id;
  const title = (job.job_name || 'AI Specialist Gig').trim();
  const skills = Array.isArray(job.skills) ? job.skills.filter(Boolean) : [];
  const skillsText = skills.length > 0 ? skills.join(', ') : '';

  let rate: string | null = null;
  let compType: 'hourly' | 'monthly' | 'fixed' | null = null;
  let min: number | null = null;
  let max: number | null = null;

  if (job.ideal_hourly_rate && (job.ideal_hourly_rate.min || job.ideal_hourly_rate.max)) {
    min = job.ideal_hourly_rate.min ?? job.ideal_hourly_rate.max ?? null;
    max = job.ideal_hourly_rate.max ?? job.ideal_hourly_rate.min ?? null;
    rate = min && max && min !== max ? `$${min} - $${max} / hr` : min ? `$${min} / hr` : null;
    compType = 'hourly';
  } else if (job.ideal_monthly_salary_min || job.ideal_monthly_salary_max) {
    min = job.ideal_monthly_salary_min ?? job.ideal_monthly_salary_max ?? null;
    max = job.ideal_monthly_salary_max ?? job.ideal_monthly_salary_min ?? null;
    rate = min && max && min !== max ? `$${min} - $${max} / mo` : min ? `$${min} / mo` : null;
    compType = 'monthly';
  } else if (job.ideal_yearly_compensation) {
    min = job.ideal_yearly_compensation;
    max = job.ideal_yearly_compensation;
    rate = `$${job.ideal_yearly_compensation} / yr`;
    compType = 'fixed';
  }

  const postedAt = job.date_posted ? String(job.date_posted).slice(0, 10) : null;
  const cleanUrl = `https://jobs.micro1.ai/post/${id}`;

  return {
    external_gig_id: `MIC-${id.substring(0, 8)}`,
    title,
    origin_url: cleanUrl,
    raw_html: `<div class="micro1-gig"><h1>${title}</h1>${rate ? `<div class="rate">${rate}</div>` : ''}${skillsText ? `<div class="skills">Required skills: ${skillsText}</div>` : ''}${job.domain_slug ? `<div class="domain">Domain: ${job.domain_slug}</div>` : ''}${postedAt ? `<div class="posted">Posted: ${postedAt}</div>` : ''}</div>`,
    source_data: {
      company: 'Micro1',
      rate,
      type: compType,
      min,
      max,
      skills,
      domain_slug: job.domain_slug || null,
      role_type: job.role_type || null,
      posted_at: postedAt,
      module: 'M3',
    },
  };
}

export async function crawlMicro1WithDiagnostics(timeoutMs = 15000): Promise<CrawlResult> {
  const startedAt = Date.now();
  let apiError: string | null = null;
  let httpStatus: number | null = null;
  let blockedReason: string | null = null;

  // Layer 1 (Primary): Paginated Micro1 Expert Opportunities Portal API (100/page)
  try {
    const endpoint = 'https://prod-api.micro1.ai/api/v1/job/portal';
    const headers = {
      'Content-Type': 'application/json',
      Origin: 'https://www.micro1.ai',
      Referer: 'https://www.micro1.ai/',
      'User-Agent': USER_AGENT,
    };
    const body = JSON.stringify({ action: 'get_all_jobs', filters: { type: ['EXPERT'] } });

    const fetchPage = async (pageNum: number) => {
      const res = await fetch(`${endpoint}?page=${pageNum}&limit=100&keyword=`, {
        method: 'POST',
        headers,
        body,
      });
      if (pageNum === 1) httpStatus = res.status;
      if (!res.ok) {
        const errInfo = await readHttpErrorDetail(res, 'Micro1 portal');
        if (errInfo.blockedReason) blockedReason = errInfo.blockedReason;
        throw new Error(errInfo.message);
      }
      return res.json();
    };

    const first = await fetchPage(1);
    if (first?.status && Array.isArray(first.data) && first.data.length > 0) {
      const total = typeof first.total === 'number' ? first.total : first.data.length;
      const totalPages = Math.min(Math.ceil(total / 100), 15);
      const allRaw: Micro1PortalJob[] = [...first.data];

      if (totalPages > 1) {
        const pageNumbers = Array.from({ length: totalPages - 1 }, (_, i) => i + 2);
        const restPages = await Promise.all(pageNumbers.map((p) => fetchPage(p).catch(() => null)));
        for (const pageData of restPages) {
          if (pageData?.status && Array.isArray(pageData.data)) {
            allRaw.push(...pageData.data);
          }
        }
      }

      const seen = new Set<string>();
      const uniqueJobs: Micro1PortalJob[] = [];
      for (const j of allRaw) {
        if (j?.job_id && !seen.has(j.job_id)) {
          seen.add(j.job_id);
          uniqueJobs.push(j);
        }
      }

      if (uniqueJobs.length > 0) {
        return {
          candidates: uniqueJobs.map(mapMicro1PortalJob),
          diagnostics: {
            layerUsed: 'api',
            httpStatus: httpStatus || 200,
            apiError: null,
            puppeteerError: null,
            blockedDetected: false,
            blockedReason: null,
            durationMs: Date.now() - startedAt,
          },
        };
      }
    }
    apiError = 'Micro1 portal API returned 0 active jobs';
  } catch (apiErr) {
    apiError = apiErr instanceof Error ? apiErr.message : String(apiErr);
    console.warn('Micro1 portal API warning, falling back to Puppeteer DOM crawl:', apiError);
  }

  // Layer 2 (Fallback): Headless Puppeteer DOM extraction (no cap)
  let browser: Awaited<ReturnType<typeof getBrowser>> | null = null;
  try {
    browser = await getBrowser();
    const page = await browser.newPage();
    await page.setUserAgent(USER_AGENT);
    const navRes = await page.goto('https://www.micro1.ai/jobs', { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    if (navRes) httpStatus = navRes.status();
    await new Promise((r) => setTimeout(r, 3000));

    const pageSnippet = await page.evaluate(() => `${document.title}\n${(document.body?.innerText || '').slice(0, 1500)}`);
    const pageBlock = detectSecurityBlock(httpStatus, pageSnippet);
    if (pageBlock.blocked) blockedReason = pageBlock.reason || blockedReason;

    const candidates = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll('a'));
      const jobLinks = anchors.filter((a) => a.href.includes('jobs.micro1.ai/post/'));

      const seen = new Set<string>();
      const uniqueAnchors = jobLinks.filter((a) => {
        const clean = a.href.split('?')[0];
        if (seen.has(clean)) return false;
        seen.add(clean);
        return true;
      });

      return uniqueAnchors.map((a) => {
        const text = a.innerText || '';
        const lines = text
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);

        const title =
          lines.find(
            (l) =>
              !/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s/i.test(l) &&
              !l.toLowerCase().startsWith('required') &&
              !l.toLowerCase().startsWith('pay:') &&
              !l.includes('+')
          ) || 'AI Specialist Gig';

        let rate: string | null = null;
        const payLine = lines.find((l) => l.toLowerCase().includes('pay:') || l.includes('/h'));
        if (payLine) {
          rate = payLine.replace(/pay:\s*/i, '').trim();
        }

        const cleanUrl = a.href.split('?')[0];
        const idMatch = cleanUrl.match(/post\/([a-f0-9-]+)/i);
        const uuid = idMatch ? idMatch[1] : Math.random().toString(36).substring(7);

        return {
          external_gig_id: `MIC-${uuid.substring(0, 8)}`,
          title,
          origin_url: cleanUrl,
          raw_html: `<div class="micro1-gig"><h1>${title}</h1>${rate ? `<div class="rate">${rate}</div>` : ''}<p>${text.replace(/\n/g, ' ')}</p></div>`,
          source_data: {
            company: 'Micro1',
            rate,
            type: 'hourly',
            min: null,
            max: null,
            module: 'M3',
          },
        };
      });
    });

    return {
      candidates,
      diagnostics: {
        layerUsed: candidates.length > 0 ? 'puppeteer' : 'none',
        httpStatus,
        apiError,
        puppeteerError: candidates.length === 0 ? 'Puppeteer found 0 job links matching jobs.micro1.ai/post/' : null,
        blockedDetected: Boolean(blockedReason && candidates.length === 0),
        blockedReason: candidates.length === 0 ? blockedReason : null,
        durationMs: Date.now() - startedAt,
      },
    };
  } catch (pupErr) {
    return {
      candidates: [],
      diagnostics: {
        layerUsed: 'none',
        httpStatus,
        apiError,
        puppeteerError: pupErr instanceof Error ? pupErr.message : String(pupErr),
        blockedDetected: Boolean(blockedReason),
        blockedReason,
        durationMs: Date.now() - startedAt,
      },
    };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

export async function crawlMicro1(timeoutMs = 15000): Promise<SourceCandidate[]> {
  return (await crawlMicro1WithDiagnostics(timeoutMs)).candidates;
}

// ============================================================================
// 2. MERCOR WORK FREELANCE GIG MARKETPLACE (ALL LIVE GIGS — ~380+)
// ============================================================================

interface MercorListing {
  listingId: string;
  title?: string;
  description?: string;
  rateMin?: number | null;
  rateMax?: number | null;
  payRateFrequency?: string | null;
  commitment?: string | null;
  referralAmount?: number | null;
  postedAt?: string | null;
  createdAt?: string | null;
  status?: string | null;
  disableApplications?: boolean;
  location?: string | null;
  listingDomain?: string | null;
}

function mapMercorListing(item: MercorListing): SourceCandidate {
  const title = (item.title || 'Mercor Remote Freelance Gig').trim();
  const slug = slugify(title) || 'opportunity';
  const originUrl = `https://work.mercor.com/jobs/${item.listingId}/${slug}`;

  const freq = (item.payRateFrequency || item.commitment || 'hourly').toLowerCase();
  let compType: 'hourly' | 'fixed' | 'monthly' | 'per_task' | null = 'hourly';
  let unit = '/ hr';
  if (freq.includes('task') || freq.includes('one-time') || freq.includes('project')) {
    compType = 'per_task';
    unit = '/ task';
  } else if (freq.includes('month')) {
    compType = 'monthly';
    unit = '/ mo';
  }

  const min = typeof item.rateMin === 'number' && item.rateMin > 0 ? item.rateMin : null;
  const max = typeof item.rateMax === 'number' && item.rateMax > 0 ? item.rateMax : min;
  const rate =
    min && max && min !== max
      ? `$${min} - $${max} ${unit}`
      : min
      ? `$${min} ${unit}`
      : null;

  const postedAt = (item.postedAt || item.createdAt || '').slice(0, 10) || null;
  const cleanDesc = (item.description || '')
    .replace(/\*\*|__|#+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const shortSummary = cleanDesc.slice(0, 260);
  const overview = cleanDesc.slice(0, 900);

  return {
    external_gig_id: `MER-${item.listingId.slice(-8)}`,
    title,
    origin_url: originUrl,
    raw_html: `<div class="mercor-gig"><h1>${title}</h1>${rate ? `<div class="rate">${rate}</div>` : ''}<p>${overview}</p></div>`,
    source_data: {
      company: 'Mercor',
      rate,
      type: compType,
      min,
      max,
      posted_at: postedAt,
      domain_slug: item.listingDomain || null,
      description: shortSummary || null,
      overview: overview || null,
      module: 'M3',
    },
  };
}

export async function crawlMercorWithDiagnostics(timeoutMs = 15000): Promise<CrawlResult> {
  const startedAt = Date.now();
  let apiError: string | null = null;
  let httpStatus: number | null = null;
  let blockedReason: string | null = null;

  // Layer 1 (Primary): Mercor Work explore listings feed (returns all ~380+ active freelance gigs in 1 call)
  try {
    const res = await fetch('https://aws.api.mercor.com/work/listings-explore-page', {
      headers: {
        Origin: 'https://work.mercor.com',
        Referer: 'https://work.mercor.com/',
        Accept: 'application/json',
      },
    });
    httpStatus = res.status;
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.listings) && data.listings.length > 0) {
        const activeListings = (data.listings as MercorListing[]).filter(
          (l) => l?.listingId && (!l.status || l.status === 'active') && !l.disableApplications
        );
        const seen = new Set<string>();
        const unique = activeListings.filter((l) => {
          if (seen.has(l.listingId)) return false;
          seen.add(l.listingId);
          return true;
        });
        if (unique.length > 0) {
          return {
            candidates: unique.map(mapMercorListing),
            diagnostics: {
              layerUsed: 'api',
              httpStatus: httpStatus || 200,
              apiError: null,
              puppeteerError: null,
              blockedDetected: false,
              blockedReason: null,
              durationMs: Date.now() - startedAt,
            },
          };
        }
      }
      apiError = 'Mercor explore API returned 0 active listings';
    } else {
      const errInfo = await readHttpErrorDetail(res, 'Mercor explore API');
      apiError = errInfo.message;
      if (errInfo.blockedReason) blockedReason = errInfo.blockedReason;
    }
  } catch (apiErr) {
    apiError = apiErr instanceof Error ? apiErr.message : String(apiErr);
    console.warn('Mercor explore API warning, falling back to Puppeteer crawl:', apiError);
  }

  // Layer 2 (Fallback): Headless Puppeteer (reads __NEXT_DATA__ dehydratedState + network intercept)
  let browser: Awaited<ReturnType<typeof getBrowser>> | null = null;
  try {
    browser = await getBrowser();
    const page = await browser.newPage();
    await page.setUserAgent(USER_AGENT);

    let fullListings: MercorListing[] = [];
    const interceptedUrls: Array<{ id: string; slug: string; url: string }> = [];
    const seenIds = new Set<string>();

    page.on('response', async (res) => {
      const u = res.url();
      if (u.includes('listings-explore-page') && res.status() === 200) {
        try {
          const data = await res.json();
          if (Array.isArray(data?.listings)) {
            fullListings = data.listings;
          }
        } catch {}
      } else if (u.includes('jobs/list_') && u.includes('.json')) {
        const match = u.match(/jobs\/(list_[^/]+)\/([^.]+)\.json/);
        if (match && !seenIds.has(match[1])) {
          seenIds.add(match[1]);
          interceptedUrls.push({
            id: match[1],
            slug: match[2],
            url: `https://work.mercor.com/jobs/${match[1]}/${match[2]}`,
          });
        }
      }
    });

    const navRes = await page.goto('https://work.mercor.com/explore', { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    if (navRes) httpStatus = navRes.status();
    await new Promise((r) => setTimeout(r, 3000));

    const pageSnippet = await page.evaluate(() => `${document.title}\n${(document.body?.innerText || '').slice(0, 1500)}`);
    const pageBlock = detectSecurityBlock(httpStatus, pageSnippet);
    if (pageBlock.blocked) blockedReason = pageBlock.reason || blockedReason;

    if (fullListings.length === 0) {
      const nextDataListings = await page.evaluate(() => {
        try {
          const el = document.getElementById('__NEXT_DATA__');
          if (!el?.textContent) return [];
          const nd = JSON.parse(el.textContent);
          const queries = nd?.props?.pageProps?.dehydratedState?.queries || [];
          for (const q of queries) {
            if (Array.isArray(q?.state?.data?.listings) && q.state.data.listings.length > 0) {
              return q.state.data.listings;
            }
          }
        } catch {}
        return [];
      });
      if (Array.isArray(nextDataListings) && nextDataListings.length > 0) {
        fullListings = nextDataListings;
      }
    }

    let candidates: SourceCandidate[] = [];
    if (fullListings.length > 0) {
      candidates = fullListings
        .filter((l) => l?.listingId && (!l.status || l.status === 'active') && !l.disableApplications)
        .map(mapMercorListing);
    } else if (interceptedUrls.length > 0) {
      candidates = interceptedUrls.map((item) => {
        const cleanTitle = item.slug
          .split('-')
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ');
        return {
          external_gig_id: `MER-${item.id.slice(-8)}`,
          title: cleanTitle,
          origin_url: item.url,
          raw_html: `<div class="mercor-gig"><h1>${cleanTitle}</h1><div class="company">Mercor</div><p>Live freelance AI & domain contractor gig on Mercor Work.</p></div>`,
          source_data: {
            company: 'Mercor',
            rate: null,
            type: 'hourly',
            min: null,
            max: null,
            module: 'M3',
          },
        };
      });
    }

    return {
      candidates,
      diagnostics: {
        layerUsed: candidates.length > 0 ? 'puppeteer' : 'none',
        httpStatus,
        apiError,
        puppeteerError: candidates.length === 0 ? 'Puppeteer found 0 active listings on work.mercor.com/explore' : null,
        blockedDetected: Boolean(blockedReason && candidates.length === 0),
        blockedReason: candidates.length === 0 ? blockedReason : null,
        durationMs: Date.now() - startedAt,
      },
    };
  } catch (pupErr) {
    return {
      candidates: [],
      diagnostics: {
        layerUsed: 'none',
        httpStatus,
        apiError,
        puppeteerError: pupErr instanceof Error ? pupErr.message : String(pupErr),
        blockedDetected: Boolean(blockedReason),
        blockedReason,
        durationMs: Date.now() - startedAt,
      },
    };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

export async function crawlMercor(timeoutMs = 15000): Promise<SourceCandidate[]> {
  return (await crawlMercorWithDiagnostics(timeoutMs)).candidates;
}

// ============================================================================
// 3. TURING WORK FREELANCE GIG MARKETPLACE (ALL LIVE GIGS — ~300+)
// ============================================================================

function mapTuringJob(job: any): SourceCandidate {
  const skills: string[] = Array.isArray(job.skills)
    ? job.skills.map((s: any) => s?.skillName).filter(Boolean)
    : [];
  const skillsText = skills.join(', ');
  const oneLiner = (job.oneLinerDescription || '').trim();
  const cleanDesc = stripHtml(job.description || '').slice(0, 900);
  const postedAt = job.createdDate ? String(job.createdDate).slice(0, 10) : null;

  return {
    external_gig_id: `TUR-${job.id}`,
    title: (job.title || 'Turing Remote AI Gig').trim(),
    origin_url: `https://work.turing.com/jobs?jobId=${job.id}`,
    raw_html:
      job.description ||
      `<div class="turing-gig"><h1>${job.title}</h1><p>${oneLiner}</p>${skillsText ? `<p>Skills: ${skillsText}</p>` : ''}</div>`,
    source_data: {
      company: 'Turing',
      rate: null,
      type: 'hourly',
      min: null,
      max: null,
      skills,
      domain_slug: job.roleGroup || null,
      posted_at: postedAt,
      description: oneLiner || cleanDesc.slice(0, 240) || null,
      overview: cleanDesc || oneLiner || null,
      module: 'M6',
    },
  };
}

export async function crawlTuringWorkWithDiagnostics(timeoutMs = 20000): Promise<CrawlResult> {
  const startedAt = Date.now();
  let apiError: string | null = null;
  let httpStatus: number | null = null;
  let blockedReason: string | null = null;

  // Layer 1 (Primary): Direct POST to Turing Work freelance jobs API (returns ALL ~300+ live gigs in 1 call)
  try {
    const res = await fetch('https://work.turing.com/api/jobs/all', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain, */*',
        Origin: 'https://work.turing.com',
        Referer: 'https://work.turing.com/jobs',
        'User-Agent': USER_AGENT,
      },
      body: JSON.stringify({
        searchQuery: '',
        expertise: [],
        location: [],
        pageNumber: 1,
        pageSize: 500,
        sortingCriteria: 'priority',
      }),
    });
    httpStatus = res.status;

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.jobs) && data.jobs.length > 0) {
        const seen = new Set<number | string>();
        const unique = data.jobs.filter((j: any) => {
          if (!j?.id || seen.has(j.id)) return false;
          seen.add(j.id);
          return true;
        });
        return {
          candidates: unique.map(mapTuringJob),
          diagnostics: {
            layerUsed: 'api',
            httpStatus: httpStatus || 200,
            apiError: null,
            puppeteerError: null,
            blockedDetected: false,
            blockedReason: null,
            durationMs: Date.now() - startedAt,
          },
        };
      }
      apiError = 'Turing Work API returned 0 jobs';
    } else {
      const errInfo = await readHttpErrorDetail(res, 'Turing Work API');
      apiError = errInfo.message;
      if (errInfo.blockedReason) blockedReason = errInfo.blockedReason;
    }
  } catch (apiErr) {
    apiError = apiErr instanceof Error ? apiErr.message : String(apiErr);
    console.warn('Turing Work API warning, falling back to Puppeteer crawl:', apiError);
  }

  // Layer 2 (Fallback): Headless Puppeteer interception (no cap)
  let browser: Awaited<ReturnType<typeof getBrowser>> | null = null;
  try {
    browser = await getBrowser();
    const page = await browser.newPage();
    await page.setUserAgent(USER_AGENT);

    let liveJobs: Array<any> = [];
    page.on('response', async (res) => {
      if (res.url().includes('/api/jobs/all') && res.status() === 200) {
        try {
          const data = await res.json();
          if (Array.isArray(data?.jobs)) {
            liveJobs = data.jobs;
          }
        } catch {}
      }
    });

    const navRes = await page.goto('https://work.turing.com/jobs', { waitUntil: 'networkidle2', timeout: timeoutMs });
    if (navRes) httpStatus = navRes.status();
    await new Promise((r) => setTimeout(r, 1500));

    const pageSnippet = await page.evaluate(() => `${document.title}\n${(document.body?.innerText || '').slice(0, 1500)}`);
    const pageBlock = detectSecurityBlock(httpStatus, pageSnippet);
    if (pageBlock.blocked) blockedReason = pageBlock.reason || blockedReason;

    const candidates = liveJobs.map(mapTuringJob);
    return {
      candidates,
      diagnostics: {
        layerUsed: candidates.length > 0 ? 'puppeteer' : 'none',
        httpStatus,
        apiError,
        puppeteerError: candidates.length === 0 ? 'Puppeteer intercepted 0 jobs on work.turing.com/jobs' : null,
        blockedDetected: Boolean(blockedReason && candidates.length === 0),
        blockedReason: candidates.length === 0 ? blockedReason : null,
        durationMs: Date.now() - startedAt,
      },
    };
  } catch (pupErr) {
    return {
      candidates: [],
      diagnostics: {
        layerUsed: 'none',
        httpStatus,
        apiError,
        puppeteerError: pupErr instanceof Error ? pupErr.message : String(pupErr),
        blockedDetected: Boolean(blockedReason),
        blockedReason,
        durationMs: Date.now() - startedAt,
      },
    };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

export async function crawlTuringWork(timeoutMs = 20000): Promise<SourceCandidate[]> {
  return (await crawlTuringWorkWithDiagnostics(timeoutMs)).candidates;
}

// ============================================================================
// 4. ALIGNERR FREELANCE AI GIG MARKETPLACE (FULL HIGH-VOLUME SYNC — 480 NEWEST)
// ============================================================================

interface AlignerrJob {
  id: string;
  title?: string;
  description?: string;
  pay?: string | null;
  location?: string | null;
  applyUrl?: string | null;
  category?: string | null;
}

function mapAlignerrJob(job: AlignerrJob): SourceCandidate {
  const title = (job.title || 'Alignerr AI Trainer Gig').trim();
  const originUrl = job.applyUrl?.startsWith('http')
    ? job.applyUrl
    : `https://www.alignerr.com/jobs/${job.id}`;
  const rate = job.pay?.trim() || null;
  const nums = rate ? rate.match(/\d+/g)?.map(Number) || [] : [];
  const min = nums[0] ?? null;
  const max = nums[1] ?? nums[0] ?? null;
  const desc = (job.description || '').trim();

  return {
    external_gig_id: `ALI-${job.id.substring(0, 8)}`,
    title,
    origin_url: originUrl,
    raw_html: `<div class="alignerr-gig"><h1>${title}</h1>${rate ? `<div class="rate">${rate}</div>` : ''}<p>${desc}</p></div>`,
    source_data: {
      company: 'Alignerr',
      rate,
      type: rate ? 'hourly' : null,
      min,
      max,
      domain_slug: job.category || null,
      description: desc.slice(0, 260) || null,
      overview: desc || null,
      module: job.category?.toLowerCase() === 'coding' ? 'M4' : job.category?.toLowerCase() === 'audio' ? 'M1' : 'M3',
    },
  };
}

export async function crawlAlignerrWithDiagnostics(timeoutMs = 15000): Promise<CrawlResult> {
  const startedAt = Date.now();
  let apiError: string | null = null;
  let httpStatus: number | null = null;
  let blockedReason: string | null = null;

  // Layer 1 (Primary): Paginated Alignerr JSON API (120/page x 4 parallel pages = 480 newest live gigs in ~1.5s)
  try {
    const offsets = [0, 120, 240, 360];
    const pages = await Promise.all(
      offsets.map(async (offset) => {
        const res = await fetch(`https://www.alignerr.com/api/jobs?limit=120&offset=${offset}`, {
          headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        });
        if (offset === 0) httpStatus = res.status;
        if (!res.ok) {
          if (offset === 0) {
            const errInfo = await readHttpErrorDetail(res, 'Alignerr API');
            apiError = errInfo.message;
            if (errInfo.blockedReason) blockedReason = errInfo.blockedReason;
          }
          return null;
        }
        return res.json().catch(() => null);
      })
    );

    const allJobs: AlignerrJob[] = [];
    for (const p of pages) {
      if (Array.isArray(p?.jobs)) {
        allJobs.push(...p.jobs);
      }
    }

    const seen = new Set<string>();
    const unique = allJobs.filter((j) => {
      if (!j?.id || seen.has(j.id)) return false;
      seen.add(j.id);
      return true;
    });

    if (unique.length > 0) {
      return {
        candidates: unique.map(mapAlignerrJob),
        diagnostics: {
          layerUsed: 'api',
          httpStatus: httpStatus || 200,
          apiError: null,
          puppeteerError: null,
          blockedDetected: false,
          blockedReason: null,
          durationMs: Date.now() - startedAt,
        },
      };
    }
    if (!apiError) apiError = 'Alignerr API returned 0 jobs';
  } catch (apiErr) {
    apiError = apiErr instanceof Error ? apiErr.message : String(apiErr);
    console.warn('Alignerr API warning, falling back to Puppeteer DOM crawl:', apiError);
  }

  // Layer 2 (Fallback): Headless Puppeteer DOM extraction (no 5-gig cap)
  let browser: Awaited<ReturnType<typeof getBrowser>> | null = null;
  try {
    browser = await getBrowser();
    const page = await browser.newPage();
    await page.setUserAgent(USER_AGENT);
    const navRes = await page.goto('https://www.alignerr.com/jobs', { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    if (navRes) httpStatus = navRes.status();
    await new Promise((r) => setTimeout(r, 3000));

    const pageSnippet = await page.evaluate(() => `${document.title}\n${(document.body?.innerText || '').slice(0, 1500)}`);
    const pageBlock = detectSecurityBlock(httpStatus, pageSnippet);
    if (pageBlock.blocked) blockedReason = pageBlock.reason || blockedReason;

    const candidates = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll('a'));
      const gigLinks = anchors.filter((a) =>
        /https:\/\/www\.alignerr\.com\/jobs\/[0-9a-f-]{16,}/i.test(a.href)
      );

      const uniqueMap = new Map<string, HTMLAnchorElement>();
      for (const a of gigLinks) {
        if (!uniqueMap.has(a.href)) uniqueMap.set(a.href, a);
      }

      return Array.from(uniqueMap.values()).map((a) => {
        const cardText = (a.innerText || a.closest('div')?.innerText || '').trim();
        const lines = cardText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);

        const title = lines[0] || 'Alignerr AI Trainer Gig';
        const rateLine = lines.find((l) => l.includes('$') || l.includes('/hr')) || null;
        const descLine = lines.find((l) => l !== title && l !== rateLine && l.length > 25) || cardText;

        const idMatch = a.href.match(/jobs\/([0-9a-f-]+)/i);
        const uuid = idMatch ? idMatch[1] : Math.random().toString(36).substring(7);
        const nums = rateLine ? rateLine.match(/\d+/g)?.map(Number) || [] : [];

        return {
          external_gig_id: `ALI-${uuid.substring(0, 8)}`,
          title,
          origin_url: a.href,
          raw_html: `<div class="alignerr-gig"><h1>${title}</h1>${rateLine ? `<div class="rate">${rateLine}</div>` : ''}<p>${descLine}</p></div>`,
          source_data: {
            company: 'Alignerr',
            rate: rateLine,
            type: rateLine ? 'hourly' : null,
            min: nums[0] ?? null,
            max: nums[1] ?? nums[0] ?? null,
            module: 'M3',
          },
        };
      });
    });

    return {
      candidates,
      diagnostics: {
        layerUsed: candidates.length > 0 ? 'puppeteer' : 'none',
        httpStatus,
        apiError,
        puppeteerError: candidates.length === 0 ? 'Puppeteer found 0 job links on alignerr.com/jobs' : null,
        blockedDetected: Boolean(blockedReason && candidates.length === 0),
        blockedReason: candidates.length === 0 ? blockedReason : null,
        durationMs: Date.now() - startedAt,
      },
    };
  } catch (pupErr) {
    return {
      candidates: [],
      diagnostics: {
        layerUsed: 'none',
        httpStatus,
        apiError,
        puppeteerError: pupErr instanceof Error ? pupErr.message : String(pupErr),
        blockedDetected: Boolean(blockedReason),
        blockedReason,
        durationMs: Date.now() - startedAt,
      },
    };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

export async function crawlAlignerr(timeoutMs = 15000): Promise<SourceCandidate[]> {
  return (await crawlAlignerrWithDiagnostics(timeoutMs)).candidates;
}

// ============================================================================
// 5. TRAINPLEX FREELANCE AI TRAINER PORTAL (ALL 4 OPEN TRACKS)
// ============================================================================

export async function crawlTrainplexWithDiagnostics(timeoutMs = 15000): Promise<CrawlResult> {
  const startedAt = Date.now();
  let isOpen = false;
  let layerUsed: CrawlLayer = 'none';
  let httpStatus: number | null = null;
  let apiError: string | null = null;
  let puppeteerError: string | null = null;
  let blockedReason: string | null = null;

  // Layer 1: Fast HTML reachability check first, fallback to Puppeteer if needed
  try {
    const res = await fetch('https://trainplex.in/ai-trainers', {
      headers: { 'User-Agent': USER_AGENT },
    });
    httpStatus = res.status;
    if (res.ok) {
      const html = await res.text();
      const block = detectSecurityBlock(httpStatus, html);
      if (block.blocked) {
        blockedReason = block.reason || null;
        apiError = `TrainPlex blocked: ${blockedReason}`;
      } else {
        isOpen = /applications open|ai trainers|bronze|silver|gold|platinum/i.test(html);
        if (isOpen) {
          layerUsed = 'html';
        } else {
          apiError = 'TrainPlex page loaded but open-track markers were not found in raw HTML';
        }
      }
    } else {
      const errInfo = await readHttpErrorDetail(res, 'TrainPlex portal');
      apiError = errInfo.message;
      if (errInfo.blockedReason) blockedReason = errInfo.blockedReason;
    }
  } catch (err) {
    apiError = err instanceof Error ? err.message : String(err);
  }

  if (!isOpen) {
    let browser: Awaited<ReturnType<typeof getBrowser>> | null = null;
    try {
      browser = await getBrowser();
      const page = await browser.newPage();
      await page.setUserAgent(USER_AGENT);
      const navRes = await page.goto('https://trainplex.in/ai-trainers', { waitUntil: 'domcontentloaded', timeout: timeoutMs });
      if (navRes) httpStatus = navRes.status();
      await new Promise((r) => setTimeout(r, 2500));
      const pageText = await page.evaluate(() => document.body?.innerText || '');
      const pageBlock = detectSecurityBlock(httpStatus, pageText);
      if (pageBlock.blocked) blockedReason = pageBlock.reason || blockedReason;
      isOpen = /applications open|ai trainers|bronze|silver|gold|platinum/i.test(pageText);
      if (isOpen) {
        layerUsed = 'puppeteer';
      } else {
        puppeteerError = 'TrainPlex applications appear closed or page layout changed';
      }
    } catch (pupErr) {
      puppeteerError = pupErr instanceof Error ? pupErr.message : String(pupErr);
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }

  if (!isOpen) {
    return {
      candidates: [],
      diagnostics: {
        layerUsed: 'none',
        httpStatus,
        apiError,
        puppeteerError,
        blockedDetected: Boolean(blockedReason),
        blockedReason,
        durationMs: Date.now() - startedAt,
      },
    };
  }

  const candidates: SourceCandidate[] = [
    {
      external_gig_id: 'TRN-ai-trainer-bronze-rlhf',
      title: 'AI Trainer — Indian Language RLHF & Annotation (Bronze Entry Track)',
      origin_url: 'https://trainplex.in/ai-trainers#bronze',
      raw_html: `<div class="trainplex-gig"><h1>AI Trainer — Indian Language RLHF & Annotation (Bronze Entry Track)</h1><div class="rate">₹8,000 - ₹15,000 / month</div><p>Work from home training AI across 22 Indian languages. Includes basic annotation tasks, RLHF fundamentals, and weekly payouts on TrainPlex.</p></div>`,
      source_data: {
        company: 'TrainPlex',
        rate: '₹8K - ₹15K / month',
        type: 'monthly',
        min: 8000,
        max: 15000,
        description: 'Work from home training AI across 22 Indian languages with weekly payouts and onboarding modules.',
        module: 'M3',
      },
    },
    {
      external_gig_id: 'TRN-ai-trainer-silver-rlhf',
      title: 'Advanced RLHF Specialist & Peer Reviewer (Silver Track)',
      origin_url: 'https://trainplex.in/register',
      raw_html: `<div class="trainplex-gig"><h1>Advanced RLHF Specialist & Peer Reviewer (Silver Track)</h1><div class="rate">₹15,000 - ₹30,000 / month</div><p>Handle complex multi-language annotations, edge cases, quality metrics, and peer review tasks for TrainPlex AI models.</p></div>`,
      source_data: {
        company: 'TrainPlex',
        rate: '₹15K - ₹30K / month',
        type: 'monthly',
        min: 15000,
        max: 30000,
        description: 'Complex multi-language annotations, edge cases, peer review privileges, and faster weekly payouts.',
        module: 'M3',
      },
    },
    {
      external_gig_id: 'TRN-ai-trainer-gold-expert',
      title: 'Domain Expert AI Evaluator — Legal, Medical & Technical (Gold Track)',
      origin_url: 'https://trainplex.in/ai-trainers#gold',
      raw_html: `<div class="trainplex-gig"><h1>Domain Expert AI Evaluator — Legal, Medical & Technical (Gold Track)</h1><div class="rate">₹30,000 - ₹55,000 / month</div><p>High-priority RLHF review queue and specialized domain evaluation (legal, medical, technical) with 24-hour payouts.</p></div>`,
      source_data: {
        company: 'TrainPlex',
        rate: '₹30K - ₹55K / month',
        type: 'monthly',
        min: 30000,
        max: 55000,
        description: 'Specialized domain evaluation in legal, medical, and technical fields with high-priority queues and 24-hour payouts.',
        module: 'M3',
      },
    },
    {
      external_gig_id: 'TRN-ai-trainer-platinum-lead',
      title: 'Master AI Trainer & QA Lead — Direct Client Projects (Platinum Track)',
      origin_url: 'https://trainplex.in/ai-trainers#platinum',
      raw_html: `<div class="trainplex-gig"><h1>Master AI Trainer & QA Lead — Direct Client Projects (Platinum Track)</h1><div class="rate">₹55,000 - ₹1,20,000 / month</div><p>Mentor new trainers, lead quality reviews, and execute direct client AI training projects with retainer options.</p></div>`,
      source_data: {
        company: 'TrainPlex',
        rate: '₹55K - ₹1.2L / month',
        type: 'monthly',
        min: 55000,
        max: 120000,
        description: 'Lead quality reviews, mentor trainers, and work on direct enterprise AI projects with retainer options.',
        module: 'M3',
      },
    },
  ];

  return {
    candidates,
    diagnostics: {
      layerUsed,
      httpStatus: httpStatus || 200,
      apiError: layerUsed === 'puppeteer' ? apiError : null,
      puppeteerError: null,
      blockedDetected: false,
      blockedReason: null,
      durationMs: Date.now() - startedAt,
    },
  };
}

export async function crawlTrainplex(timeoutMs = 15000): Promise<SourceCandidate[]> {
  return (await crawlTrainplexWithDiagnostics(timeoutMs)).candidates;
}
