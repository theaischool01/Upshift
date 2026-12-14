// ============================================================================
// UPSHIFT PLATFORM: Extended Marketplace Crawlers (11 Additional Live Sources)
// Freelancer.com, Braintrust, RemoteOK, We Work Remotely, PeoplePerHour,
// Dribbble Jobs, Arc.dev, RWS/OneForma, ProBlogger, Wellfound, Internshala
// Every crawler returns full CrawlResult diagnostics for Health Monitoring.
// ============================================================================

import { SourceCandidate } from '@/services/sources/base';
import { CrawlResult } from '@/lib/crawler';
import { CrawlLayer, detectSecurityBlock } from '@/services/sources/health';
import { TrackModuleId } from '@/types';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function decodeHtml(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&#8217;|&#8216;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"')
    .replace(/&#8211;|&#8212;/g, '-')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function stripTags(html: string): string {
  return decodeHtml(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

function hashId(str: string): string {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function inferModule(text: string, fallback: TrackModuleId = 'M4'): TrackModuleId {
  const l = text.toLowerCase();
  if (/\b(video edit|reels|tiktok|youtube shorts|short[- ]form|motion graphic|premiere|after effects|capcut|audio|voiceover)\b/.test(l)) {
    return 'M1';
  }
  if (/\b(graphic design|brand design|ui\/ux|ux\/ui|figma|illustrator|photoshop|logo|3d artist|product designer|visual design|web designer|canva|dribbble)\b/.test(l)) {
    return 'M2';
  }
  if (/\b(annotat|rlhf|ai train|data label|red[- ]team|search relevance|pronunciation|llm eval|prompt eval|oneforma)\b/.test(l)) {
    return 'M3';
  }
  if (/\b(ai agent|langgraph|n8n|zapier|make\.com|workflow automation|chatbot|rpa|autonomous|agentic|llmops)\b/.test(l)) {
    return 'M6';
  }
  if (/\b(marketing|seo|copywrit|content writ|social media|sales|lead gen|growth|ppc|google ads|meta ads|outbound|ghostwrit|blog|newsletter|brand manager|email marketing|cold call)\b/.test(l)) {
    return 'M5';
  }
  if (/\b(developer|engineer|full[- ]stack|frontend|backend|react|next\.js|node\.js|python|typescript|wordpress|shopify|webflow|mobile|ios|android|devops|software|coding|web app|saas)\b/.test(l)) {
    return 'M4';
  }
  return fallback;
}

async function fetchWithTimeout(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = 12000
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  return fetch(url, {
    redirect: 'follow',
    signal: ctrl.signal,
    headers: { 'User-Agent': USER_AGENT, ...headers },
  }).finally(() => clearTimeout(timer));
}

function makeErrorResult(
  startedAt: number,
  httpStatus: number | null,
  apiError: string,
  blockedReason: string | null = null
): CrawlResult {
  return {
    candidates: [],
    diagnostics: {
      layerUsed: 'none',
      httpStatus,
      apiError,
      puppeteerError: null,
      blockedDetected: Boolean(blockedReason),
      blockedReason,
      durationMs: Date.now() - startedAt,
    },
  };
}

function makeSuccessResult(
  candidates: SourceCandidate[],
  layerUsed: CrawlLayer,
  httpStatus: number | null,
  startedAt: number
): CrawlResult {
  return {
    candidates,
    diagnostics: {
      layerUsed: candidates.length > 0 ? layerUsed : 'none',
      httpStatus: httpStatus || 200,
      apiError: candidates.length === 0 ? 'Endpoint returned 0 parseable listings' : null,
      puppeteerError: null,
      blockedDetected: false,
      blockedReason: null,
      durationMs: Date.now() - startedAt,
    },
  };
}

// ============================================================================
// 7. FREELANCER.COM — Paginated Active Projects JSON API (~400 newest gigs)
// ============================================================================

export async function crawlFreelancerWithDiagnostics(): Promise<CrawlResult> {
  const startedAt = Date.now();
  try {
    const offsets = [0, 100, 200, 300];
    let firstStatus: number | null = null;
    let firstBlock: string | null = null;

    const pages = await Promise.all(
      offsets.map(async (offset, idx) => {
        try {
          const res = await fetchWithTimeout(
            `https://www.freelancer.com/api/projects/0.1/projects/active/?limit=100&offset=${offset}&compact=true&job_details=true&full_description=true`,
            { Accept: 'application/json' }
          );
          if (idx === 0) {
            firstStatus = res.status;
            if (!res.ok) {
              const txt = (await res.text().catch(() => '')).slice(0, 1000);
              const blk = detectSecurityBlock(res.status, txt);
              if (blk.blocked) firstBlock = blk.reason || null;
            }
          }
          if (!res.ok) return [];
          const json = await res.json().catch(() => null);
          return Array.isArray(json?.result?.projects) ? json.result.projects : [];
        } catch {
          return [];
        }
      })
    );

    if (firstStatus && firstStatus >= 400 && pages.every((p) => p.length === 0)) {
      return makeErrorResult(startedAt, firstStatus, `Freelancer API HTTP ${firstStatus}`, firstBlock);
    }

    const projects: any[] = pages.flat();
    const seen = new Set<string>();
    const candidates: SourceCandidate[] = [];

    for (const p of projects) {
      if (!p?.id || !p?.title || !p?.seo_url) continue;
      const extId = `FRL-${p.id}`;
      if (seen.has(extId)) continue;
      seen.add(extId);

      const title = String(p.title).trim();
      const originUrl = `https://www.freelancer.com/projects/${String(p.seo_url).replace(/^\/+/, '')}`;
      const currCode = p.currency?.code || 'USD';
      const currSign = p.currency?.sign || (currCode === 'USD' ? '$' : `${currCode} `);
      const isHourly = p.type === 'hourly';
      const min = typeof p.budget?.minimum === 'number' && p.budget.minimum > 0 ? p.budget.minimum : null;
      const max = typeof p.budget?.maximum === 'number' && p.budget.maximum > 0 ? p.budget.maximum : min;
      const suffix = isHourly ? ' / hr' : ' fixed';
      const rate =
        min && max && min !== max
          ? `${currSign}${min} - ${currSign}${max}${suffix}`
          : min
          ? `${currSign}${min}${suffix}`
          : null;

      const skills: string[] = Array.isArray(p.jobs)
        ? p.jobs.map((j: any) => j?.name).filter(Boolean)
        : [];
      const desc = stripTags(String(p.description || p.preview_description || '')).slice(0, 900);
      const postedAt = p.time_submitted ? new Date(p.time_submitted * 1000).toISOString().slice(0, 10) : null;
      const mod = inferModule(`${title} ${skills.join(' ')} ${desc}`, 'M4');

      candidates.push({
        external_gig_id: extId,
        title,
        origin_url: originUrl,
        raw_html: `<div class="freelancer-gig"><h1>${title}</h1>${rate ? `<div class="rate">${rate}</div>` : ''}<p>${desc}</p>${skills.length ? `<div class="skills">Skills: ${skills.join(', ')}</div>` : ''}</div>`,
        source_data: {
          company: 'Freelancer.com Client',
          rate,
          type: isHourly ? 'hourly' : 'fixed',
          min,
          max,
          currency: currCode,
          skills,
          posted_at: postedAt,
          description: desc.slice(0, 260) || null,
          overview: desc || null,
          module: mod,
        },
      });
    }

    return makeSuccessResult(candidates, 'api', firstStatus || 200, startedAt);
  } catch (err) {
    return makeErrorResult(startedAt, null, err instanceof Error ? err.message : 'Freelancer crawl failed');
  }
}

// ============================================================================
// 8. BRAINTRUST — Dynamic Full-Board Paginated Public Jobs JSON API (~176 gigs)
// ============================================================================

export async function crawlBraintrustWithDiagnostics(): Promise<CrawlResult> {
  const startedAt = Date.now();
  try {
    const firstRes = await fetchWithTimeout('https://app.usebraintrust.com/api/jobs?page=1', {
      Accept: 'application/json',
    });
    const firstStatus = firstRes.status;
    if (!firstRes.ok) {
      const txt = (await firstRes.text().catch(() => '')).slice(0, 1000);
      const blk = detectSecurityBlock(firstStatus, txt);
      return makeErrorResult(startedAt, firstStatus, `Braintrust API HTTP ${firstStatus}`, blk.blocked ? blk.reason || null : null);
    }

    const firstJson = await firstRes.json().catch(() => null);
    const totalCount = typeof firstJson?.count === 'number' ? firstJson.count : 120;
    const totalPages = Math.min(Math.max(Math.ceil(totalCount / 20), 1), 15);

    const restPages =
      totalPages > 1
        ? await Promise.all(
            Array.from({ length: totalPages - 1 }, (_, i) => i + 2).map((page) =>
              fetchWithTimeout(`https://app.usebraintrust.com/api/jobs?page=${page}`, {
                Accept: 'application/json',
              })
                .then((r) => (r.ok ? r.json().catch(() => null) : null))
                .catch(() => null)
            )
          )
        : [];

    const pages = [firstJson, ...restPages];

    const seen = new Set<string>();
    const candidates: SourceCandidate[] = [];

    for (const pg of pages) {
      const rows: any[] = Array.isArray(pg?.results) ? pg.results : [];
      for (const j of rows) {
        if (!j?.id || !j?.title) continue;
        const extId = `BRT-${j.id}`;
        if (seen.has(extId)) continue;
        seen.add(extId);

        const title = String(j.title).trim();
        const originUrl = `https://app.usebraintrust.com/jobs/${j.id}/`;
        const company = j.employer?.name ? String(j.employer.name).trim() : 'Braintrust Client';
        const min = j.budget_minimum_usd ? Number(j.budget_minimum_usd) : null;
        const max = j.budget_maximum_usd ? Number(j.budget_maximum_usd) : min;
        const payType = String(j.payment_type || 'hourly').toLowerCase();
        const isHourly = payType.includes('hour');
        const unit = isHourly ? '/ hr' : payType.includes('month') ? '/ mo' : '';
        const rate =
          min && max && min !== max
            ? `$${min} - $${max} ${unit}`.trim()
            : min
            ? `$${min} ${unit}`.trim()
            : null;

        const skills: string[] = [
          ...(Array.isArray(j.main_skills) ? j.main_skills.map((s: any) => s?.name || s) : []),
          ...(Array.isArray(j.job_skills) ? j.job_skills.map((s: any) => s?.skill?.name || s?.name || s) : []),
        ].filter((s): s is string => typeof s === 'string' && s.length > 0);
        const uniqueSkills = Array.from(new Set(skills)).slice(0, 12);

        const roleName = j.role?.name ? String(j.role.name) : '';
        const postedAt = j.created ? String(j.created).slice(0, 10) : null;
        const desc = `${title} for ${company}${roleName ? ` (${roleName})` : ''}${j.expected_hours_per_week ? ` · ~${j.expected_hours_per_week} hrs/week` : ''}${uniqueSkills.length ? `. Key skills: ${uniqueSkills.join(', ')}.` : '.'}`;
        const mod = inferModule(`${title} ${roleName} ${uniqueSkills.join(' ')}`, 'M4');

        candidates.push({
          external_gig_id: extId,
          title,
          origin_url: originUrl,
          raw_html: `<div class="braintrust-gig"><h1>${title}</h1><div class="company">${company}</div>${rate ? `<div class="rate">${rate}</div>` : ''}<p>${desc}</p></div>`,
          source_data: {
            company,
            rate,
            type: isHourly ? 'hourly' : 'fixed',
            min: Number.isFinite(min) ? min : null,
            max: Number.isFinite(max) ? max : null,
            currency: 'USD',
            skills: uniqueSkills,
            domain_slug: roleName || null,
            posted_at: postedAt,
            description: desc.slice(0, 260),
            overview: desc,
            module: mod,
          },
        });
      }
    }

    return makeSuccessResult(candidates, 'api', firstStatus || 200, startedAt);
  } catch (err) {
    return makeErrorResult(startedAt, null, err instanceof Error ? err.message : 'Braintrust crawl failed');
  }
}

// ============================================================================
// 9. REMOTEOK — Official Public JSON API (~100 live remote roles)
// ============================================================================

export async function crawlRemoteOkWithDiagnostics(): Promise<CrawlResult> {
  const startedAt = Date.now();
  try {
    const res = await fetchWithTimeout('https://remoteok.com/api', { Accept: 'application/json' });
    if (!res.ok) {
      const txt = (await res.text().catch(() => '')).slice(0, 1000);
      const blk = detectSecurityBlock(res.status, txt);
      return makeErrorResult(startedAt, res.status, `RemoteOK API HTTP ${res.status}`, blk.blocked ? blk.reason || null : null);
    }

    const items: any[] = await res.json();
    const seen = new Set<string>();
    const candidates: SourceCandidate[] = [];

    for (const j of Array.isArray(items) ? items : []) {
      if (!j?.id || !j?.position || !j?.url) continue;
      const extId = `ROK-${j.id}`;
      if (seen.has(extId)) continue;
      seen.add(extId);

      const title = decodeHtml(String(j.position));
      const company = decodeHtml(String(j.company || 'RemoteOK Client'));
      const originUrl = String(j.url).startsWith('http') ? String(j.url) : `https://remoteok.com${j.url}`;
      const min = typeof j.salary_min === 'number' && j.salary_min > 0 ? j.salary_min : null;
      const max = typeof j.salary_max === 'number' && j.salary_max > 0 ? j.salary_max : min;
      const rate =
        min && max && min !== max
          ? `$${min.toLocaleString()} - $${max.toLocaleString()} / yr`
          : min
          ? `$${min.toLocaleString()} / yr`
          : null;
      const tags: string[] = Array.isArray(j.tags) ? j.tags.filter(Boolean).slice(0, 10) : [];
      const desc = stripTags(String(j.description || '')).slice(0, 900);
      const postedAt = j.date ? String(j.date).slice(0, 10) : null;
      const mod = inferModule(`${title} ${tags.join(' ')} ${desc.slice(0, 300)}`, 'M4');

      candidates.push({
        external_gig_id: extId,
        title,
        origin_url: originUrl,
        raw_html: `<div class="remoteok-gig"><h1>${title}</h1><div class="company">${company}</div>${rate ? `<div class="rate">${rate}</div>` : ''}<p>${desc}</p></div>`,
        source_data: {
          company,
          rate,
          type: rate ? 'fixed' : null,
          min,
          max,
          currency: 'USD',
          skills: tags,
          posted_at: postedAt,
          description: desc.slice(0, 260) || `${title} at ${company}`,
          overview: desc || `${title} remote role at ${company}.`,
          module: mod,
        },
      });
    }

    return makeSuccessResult(candidates, 'api', res.status, startedAt);
  } catch (err) {
    return makeErrorResult(startedAt, null, err instanceof Error ? err.message : 'RemoteOK crawl failed');
  }
}

// ============================================================================
// 10. WE WORK REMOTELY — Multi-Category Official RSS Feeds (~400 newest gigs)
// ============================================================================

const WWR_RSS_FEEDS = [
  'https://weworkremotely.com/remote-jobs.rss',
  'https://weworkremotely.com/categories/remote-programming-jobs.rss',
  'https://weworkremotely.com/categories/remote-design-jobs.rss',
  'https://weworkremotely.com/categories/remote-full-stack-programming-jobs.rss',
  'https://weworkremotely.com/categories/remote-front-end-programming-jobs.rss',
  'https://weworkremotely.com/categories/remote-back-end-programming-jobs.rss',
  'https://weworkremotely.com/categories/remote-sales-and-marketing-jobs.rss',
  'https://weworkremotely.com/categories/remote-devops-sysadmin-jobs.rss',
];

export async function crawlWeWorkRemotelyWithDiagnostics(): Promise<CrawlResult> {
  const startedAt = Date.now();
  try {
    let firstStatus: number | null = null;
    let firstBlock: string | null = null;

    const xmlFeeds = await Promise.all(
      WWR_RSS_FEEDS.map(async (feedUrl, idx) => {
        try {
          const res = await fetchWithTimeout(feedUrl, {
            Accept: 'application/rss+xml, application/xml, text/xml',
          });
          const txt = await res.text().catch(() => '');
          if (idx === 0) {
            firstStatus = res.status;
            if (!res.ok) {
              const blk = detectSecurityBlock(res.status, txt.slice(0, 1000));
              if (blk.blocked) firstBlock = blk.reason || null;
            }
          }
          return res.ok ? txt : '';
        } catch {
          return '';
        }
      })
    );

    if (firstStatus && firstStatus >= 400 && xmlFeeds.every((x) => !x)) {
      return makeErrorResult(startedAt, firstStatus, `WeWorkRemotely RSS HTTP ${firstStatus}`, firstBlock);
    }

    const seen = new Set<string>();
    const parsedItems: Array<{ candidate: SourceCandidate; ts: number }> = [];

    for (const xml of xmlFeeds) {
      if (!xml) continue;
      const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
      let match: RegExpExecArray | null;
      let perFeedCount = 0;

      while ((match = itemRegex.exec(xml)) !== null && perFeedCount < 80) {
        const block = match[1];
        const rawTitle = decodeHtml((block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '').trim());
        const rawLink = decodeHtml((block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim()).split('?')[0];
        const rawCategory = decodeHtml((block.match(/<category>([\s\S]*?)<\/category>/i)?.[1] || '').trim());
        const rawDesc = stripTags(block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || '').slice(0, 900);
        const rawDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '').trim();

        if (!rawTitle || !rawLink || !rawLink.startsWith('http')) continue;

        const extId = `WWR-${hashId(rawLink)}`;
        if (seen.has(extId)) continue;
        seen.add(extId);
        perFeedCount++;

        let company = 'We Work Remotely Client';
        let title = rawTitle;
        const colonIdx = rawTitle.indexOf(':');
        if (colonIdx > 1 && colonIdx < 50) {
          company = rawTitle.slice(0, colonIdx).trim();
          title = rawTitle.slice(colonIdx + 1).trim();
        }

        let postedAt: string | null = null;
        let ts = 0;
        if (rawDate) {
          const d = new Date(rawDate);
          if (!Number.isNaN(d.getTime())) {
            postedAt = d.toISOString().slice(0, 10);
            ts = d.getTime();
          }
        }

        const mod = inferModule(`${title} ${rawCategory} ${rawDesc.slice(0, 300)}`, 'M4');

        parsedItems.push({
          ts,
          candidate: {
            external_gig_id: extId,
            title,
            origin_url: rawLink,
            raw_html: `<div class="wwr-gig"><h1>${title}</h1><div class="company">${company}</div><p>${rawDesc}</p></div>`,
            source_data: {
              company,
              rate: null,
              type: null,
              min: null,
              max: null,
              skills: rawCategory ? [rawCategory] : [],
              domain_slug: rawCategory || null,
              posted_at: postedAt,
              description: rawDesc.slice(0, 260) || `${title} at ${company}`,
              overview: rawDesc || `${title} remote role posted by ${company}.`,
              module: mod,
            },
          },
        });
      }
    }

    // Keep the 400 newest unique gigs across all 8 category feeds (fast & safe within Vercel 60s)
    const candidates = parsedItems
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 400)
      .map((x) => x.candidate);

    return makeSuccessResult(candidates, 'api', firstStatus || 200, startedAt);
  } catch (err) {
    return makeErrorResult(startedAt, null, err instanceof Error ? err.message : 'WeWorkRemotely RSS failed');
  }
}

// ============================================================================
// 11. PEOPLEPERHOUR — Live SSR HTML (Pages 1–8, ~160 active freelance gigs)
// ============================================================================

export async function crawlPeoplePerHourWithDiagnostics(): Promise<CrawlResult> {
  const startedAt = Date.now();
  try {
    let firstStatus: number | null = null;
    let firstBlock: string | null = null;

    const htmlPages = await Promise.all(
      [1, 2, 3, 4, 5, 6, 7, 8].map(async (page) => {
        const url =
          page === 1
            ? 'https://www.peopleperhour.com/freelance-jobs'
            : `https://www.peopleperhour.com/freelance-jobs?page=${page}`;
        try {
          const res = await fetchWithTimeout(url);
          const txt = await res.text().catch(() => '');
          if (page === 1) {
            firstStatus = res.status;
            const blk = detectSecurityBlock(res.status, txt);
            if (blk.blocked) firstBlock = blk.reason || null;
          }
          return res.ok ? txt : '';
        } catch {
          return '';
        }
      })
    );

    if (firstStatus && firstStatus >= 400) {
      return makeErrorResult(startedAt, firstStatus, `PeoplePerHour HTTP ${firstStatus}`, firstBlock);
    }

    const seen = new Set<string>();
    const candidates: SourceCandidate[] = [];

    for (const html of htmlPages) {
      if (!html) continue;
      const cardRe =
        /<a[^>]*href="(https:\/\/www\.peopleperhour\.com\/freelance-jobs\/[^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]{0,600}?(?:<p[^>]*class="[^"]*item__desc[^"]*"[^>]*>([\s\S]*?)<\/p>)?/gi;
      let m: RegExpExecArray | null;
      while ((m = cardRe.exec(html)) !== null) {
        const originUrl = m[1].split('?')[0];
        const title = stripTags(m[2]);
        const desc = m[3] ? stripTags(m[3]).slice(0, 900) : '';
        if (!title || title.length < 4) continue;

        const idMatch = originUrl.match(/-(\d+)$/);
        const extId = idMatch ? `PPH-${idMatch[1]}` : `PPH-${hashId(originUrl)}`;
        if (seen.has(extId)) continue;
        seen.add(extId);

        const payMatch = desc.match(/(?:[$£€]\s?\d[\d,]*(?:\s?-\s?[$£€]?\s?\d[\d,]*)?(?:\s*(?:USD|GBP|EUR)?\s*(?:per\s+(?:hour|month|hr)|\/\s*(?:hr|h|mo))?)?)/i);
        const rate = payMatch ? payMatch[0].trim() : null;
        const mod = inferModule(`${title} ${originUrl} ${desc.slice(0, 300)}`, 'M4');

        candidates.push({
          external_gig_id: extId,
          title,
          origin_url: originUrl,
          raw_html: `<div class="pph-gig"><h1>${title}</h1>${rate ? `<div class="rate">${rate}</div>` : ''}<p>${desc}</p></div>`,
          source_data: {
            company: 'PeoplePerHour Client',
            rate,
            type: rate && /hr|hour/i.test(rate) ? 'hourly' : rate ? 'fixed' : null,
            min: null,
            max: null,
            description: desc.slice(0, 260) || title,
            overview: desc || `${title} freelance project on PeoplePerHour.`,
            module: mod,
          },
        });
      }
    }

    return makeSuccessResult(candidates, 'html', firstStatus || 200, startedAt);
  } catch (err) {
    return makeErrorResult(startedAt, null, err instanceof Error ? err.message : 'PeoplePerHour crawl failed');
  }
}

// ============================================================================
// 12. DRIBBBLE JOBS — Live SSR HTML (~35+ design, brand & UI roles)
// ============================================================================

export async function crawlDribbbleWithDiagnostics(): Promise<CrawlResult> {
  const startedAt = Date.now();
  try {
    const res = await fetchWithTimeout('https://dribbble.com/jobs');
    const html = await res.text().catch(() => '');
    const blk = detectSecurityBlock(res.status, html);
    if (!res.ok || blk.blocked) {
      return makeErrorResult(startedAt, res.status, `Dribbble Jobs HTTP ${res.status}`, blk.blocked ? blk.reason || null : null);
    }

    const liRe = /<li[^>]*class="[^"]*job-list-item[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
    const seen = new Set<string>();
    const candidates: SourceCandidate[] = [];
    let m: RegExpExecArray | null;

    while ((m = liRe.exec(html)) !== null) {
      const card = m[1];
      const hrefMatch = card.match(/href="(\/jobs\/(\d+)[^"]*)"/i);
      if (!hrefMatch) continue;

      const cleanPath = hrefMatch[1].split('?')[0];
      const jobNum = hrefMatch[2];
      const originUrl = `https://dribbble.com${cleanPath}`;
      const extId = `DRB-${jobNum}`;
      if (seen.has(extId)) continue;
      seen.add(extId);

      const titleMatch = card.match(/class="[^"]*job-board-job-title[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/i);
      const companyMatch =
        card.match(/class="[^"]*job-board-job-company[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/i) ||
        card.match(/<h4[^>]*>([\s\S]*?)<\/h4>/i);
      const locationMatch = card.match(/class="[^"]*location[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/i);

      const slugTitle = cleanPath
        .replace(/^\/jobs\/\d+-?/, '')
        .split('-')
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
        .join(' ')
        .trim();

      const title = (titleMatch ? stripTags(titleMatch[1]) : '') || slugTitle || 'Design Role';
      const company = (companyMatch ? stripTags(companyMatch[1]) : '') || 'Dribbble Client';
      const loc = locationMatch ? stripTags(locationMatch[1]) : 'Remote / Global';
      const desc = `${title} at ${company} (${loc}). Design opportunity listed on Dribbble Jobs.`;
      const mod = inferModule(`${title} ${desc}`, 'M2');

      candidates.push({
        external_gig_id: extId,
        title,
        origin_url: originUrl,
        raw_html: `<div class="dribbble-gig"><h1>${title}</h1><div class="company">${company}</div><p>${desc}</p></div>`,
        source_data: {
          company,
          rate: null,
          type: null,
          min: null,
          max: null,
          description: desc,
          overview: desc,
          module: mod,
        },
      });
    }

    return makeSuccessResult(candidates, 'html', res.status, startedAt);
  } catch (err) {
    return makeErrorResult(startedAt, null, err instanceof Error ? err.message : 'Dribbble Jobs crawl failed');
  }
}

// ============================================================================
// 13. ARC.DEV — Multi-Role Next.js __NEXT_DATA__ (~96+ live remote roles)
// ============================================================================

const ARC_FEED_URLS = [
  'https://arc.dev/remote-jobs',
  'https://arc.dev/remote-jobs/react',
  'https://arc.dev/remote-jobs/python',
  'https://arc.dev/remote-jobs/typescript',
  'https://arc.dev/remote-jobs/node-js',
  'https://arc.dev/remote-jobs/ai',
  'https://arc.dev/remote-jobs/design',
  'https://arc.dev/remote-jobs/marketing',
];

export async function crawlArcDevWithDiagnostics(): Promise<CrawlResult> {
  const startedAt = Date.now();
  try {
    let firstStatus: number | null = null;
    let firstBlock: string | null = null;

    const payloads = await Promise.all(
      ARC_FEED_URLS.map(async (url, idx) => {
        try {
          const res = await fetchWithTimeout(url);
          const html = await res.text().catch(() => '');
          if (idx === 0) {
            firstStatus = res.status;
            const blk = detectSecurityBlock(res.status, html);
            if (blk.blocked) firstBlock = blk.reason || null;
          }
          if (!res.ok) return null;
          const ndMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
          if (!ndMatch) return null;
          return JSON.parse(ndMatch[1]);
        } catch {
          return null;
        }
      })
    );

    if (firstStatus && firstStatus >= 400 && payloads.every((p) => !p)) {
      return makeErrorResult(startedAt, firstStatus, `Arc.dev HTTP ${firstStatus}`, firstBlock);
    }

    const seen = new Set<string>();
    const candidates: SourceCandidate[] = [];

    for (const nd of payloads) {
      if (!nd) continue;
      const pp = nd?.props?.pageProps || {};
      const arcJobs: any[] = Array.isArray(pp.arcJobs) ? pp.arcJobs : [];
      const extJobs: any[] = Array.isArray(pp.externalJobs) ? pp.externalJobs : [];

      for (const item of [...arcJobs, ...extJobs]) {
        if (!item?.randomKey || !item?.title) continue;
        const extId = `ARC-${item.randomKey}`;
        if (seen.has(extId)) continue;
        seen.add(extId);

        const title = String(item.title).trim();
        const urlSlug = item.urlString ? `${item.urlString}-${item.randomKey}` : item.randomKey;
        const originUrl = `https://arc.dev/remote-jobs/details/${urlSlug}`;
        const company = item.company?.name ? String(item.company.name) : 'Arc.dev Client';
        const min = typeof item.minAnnualSalary === 'number' && item.minAnnualSalary > 0 ? item.minAnnualSalary : null;
        const max = typeof item.maxAnnualSalary === 'number' && item.maxAnnualSalary > 0 ? item.maxAnnualSalary : min;
        const rate =
          min && max && min !== max
            ? `$${min.toLocaleString()} - $${max.toLocaleString()} / yr`
            : min
            ? `$${min.toLocaleString()} / yr`
            : null;
        const roleTag = item.jobRole || item.positionType || '';
        const postedAt = item.postedAt ? new Date(item.postedAt * 1000).toISOString().slice(0, 10) : null;
        const desc = `${title} at ${company}${item.jobType ? ` (${item.jobType})` : ''}${roleTag ? ` · ${roleTag}` : ''}. Remote role listed on Arc.dev.`;
        const mod = inferModule(`${title} ${roleTag}`, 'M4');

        candidates.push({
          external_gig_id: extId,
          title,
          origin_url: originUrl,
          raw_html: `<div class="arc-gig"><h1>${title}</h1><div class="company">${company}</div>${rate ? `<div class="rate">${rate}</div>` : ''}<p>${desc}</p></div>`,
          source_data: {
            company,
            rate,
            type: rate ? 'fixed' : null,
            min,
            max,
            currency: 'USD',
            skills: roleTag ? [roleTag] : [],
            posted_at: postedAt,
            description: desc,
            overview: desc,
            level: String(item.experienceLevel || '').toLowerCase().includes('senior') ? 'Expert' : 'Intermediate',
            module: mod,
          },
        });
      }
    }

    return makeSuccessResult(candidates, 'html', firstStatus || 200, startedAt);
  } catch (err) {
    return makeErrorResult(startedAt, null, err instanceof Error ? err.message : 'Arc.dev crawl failed');
  }
}

// ============================================================================
// 14. RWS / ONEFORMA — Full Paginated SSR HTML (/projects/page/1..5/)
// ============================================================================

export async function crawlOneFormaWithDiagnostics(): Promise<CrawlResult> {
  const startedAt = Date.now();
  try {
    let firstStatus: number | null = null;
    let firstBlock: string | null = null;

    const htmlPages = await Promise.all(
      [1, 2, 3, 4, 5].map(async (page) => {
        const url = page === 1 ? 'https://www.oneforma.com/projects/' : `https://www.oneforma.com/projects/page/${page}/`;
        try {
          const res = await fetchWithTimeout(url);
          const html = await res.text().catch(() => '');
          if (page === 1) {
            firstStatus = res.status;
            const blk = detectSecurityBlock(res.status, html);
            if (blk.blocked) firstBlock = blk.reason || null;
          }
          return res.ok ? html : '';
        } catch {
          return '';
        }
      })
    );

    if (firstStatus && firstStatus >= 400 && htmlPages.every((h) => !h)) {
      return makeErrorResult(startedAt, firstStatus, `OneForma HTTP ${firstStatus}`, firstBlock);
    }

    const seen = new Set<string>();
    const candidates: SourceCandidate[] = [];

    for (const html of htmlPages) {
      if (!html) continue;
      const cardRe =
        /<h3[^>]*class="[^"]*jc-title[^"]*"[^>]*>\s*<a[^>]*href="(https:\/\/www\.oneforma\.com\/projects\/[^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/h3>[\s\S]{0,600}?(?:<p[^>]*class="[^"]*jc-desc[^"]*"[^>]*>([\s\S]*?)<\/p>)?/gi;
      let m: RegExpExecArray | null;

      while ((m = cardRe.exec(html)) !== null) {
        const originUrl = m[1].split('?')[0];
        const title = stripTags(m[2]);
        const desc = m[3] ? stripTags(m[3]).slice(0, 900) : `${title} AI data & language freelance project on RWS OneForma.`;
        if (!title || originUrl === 'https://www.oneforma.com/projects/') continue;

        const extId = `ONF-${hashId(originUrl)}`;
        if (seen.has(extId)) continue;
        seen.add(extId);

        const mod = inferModule(`${title} ${desc}`, 'M3');

        candidates.push({
          external_gig_id: extId,
          title,
          origin_url: originUrl,
          raw_html: `<div class="oneforma-gig"><h1>${title}</h1><div class="company">RWS OneForma</div><p>${desc}</p></div>`,
          source_data: {
            company: 'RWS OneForma',
            rate: null,
            type: 'per_task',
            min: null,
            max: null,
            description: desc.slice(0, 260),
            overview: desc,
            module: mod,
          },
        });
      }
    }

    return makeSuccessResult(candidates, 'html', firstStatus || 200, startedAt);
  } catch (err) {
    return makeErrorResult(startedAt, null, err instanceof Error ? err.message : 'OneForma crawl failed');
  }
}

// ============================================================================
// 15. PROBLOGGER JOB BOARD — Paginated Live SSR HTML (/jobs/page/1..3/)
// ============================================================================

export async function crawlProBloggerWithDiagnostics(): Promise<CrawlResult> {
  const startedAt = Date.now();
  try {
    let firstStatus: number | null = null;
    let firstBlock: string | null = null;

    const htmlPages = await Promise.all(
      [1, 2, 3].map(async (page) => {
        const url = page === 1 ? 'https://problogger.com/jobs/' : `https://problogger.com/jobs/page/${page}/`;
        try {
          const res = await fetchWithTimeout(url);
          const html = await res.text().catch(() => '');
          if (page === 1) {
            firstStatus = res.status;
            const blk = detectSecurityBlock(res.status, html);
            if (blk.blocked) firstBlock = blk.reason || null;
          }
          return res.ok ? html : '';
        } catch {
          return '';
        }
      })
    );

    if (firstStatus && firstStatus >= 400 && htmlPages.every((h) => !h)) {
      return makeErrorResult(startedAt, firstStatus, `ProBlogger HTTP ${firstStatus}`, firstBlock);
    }

    const seen = new Set<string>();
    const candidates: SourceCandidate[] = [];

    for (const html of htmlPages) {
      if (!html) continue;
      const rowRe =
        /<div[^>]*class="[^"]*wpjb-col-title[^"]*"[^>]*>[\s\S]*?<a[^>]*href="(https:\/\/problogger\.com\/jobs\/job\/[^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<span[^>]*class="[^"]*wpjb-sub[^"]*"[^>]*>([\s\S]*?)<\/span>)?[\s\S]{0,600}?<\/div>/gi;
      let m: RegExpExecArray | null;

      while ((m = rowRe.exec(html)) !== null) {
        const originUrl = m[1].split('?')[0];
        const title = stripTags(m[2]);
        const company = (m[3] ? stripTags(m[3]) : '') || 'ProBlogger Client';
        if (!title) continue;

        const extId = `PBL-${hashId(originUrl)}`;
        if (seen.has(extId)) continue;
        seen.add(extId);

        const desc = `${title} posted by ${company} on ProBlogger Job Board (remote freelance writing / content / AI prompt role).`;
        const mod = inferModule(`${title} ${desc}`, 'M5');

        candidates.push({
          external_gig_id: extId,
          title,
          origin_url: originUrl,
          raw_html: `<div class="problogger-gig"><h1>${title}</h1><div class="company">${company}</div><p>${desc}</p></div>`,
          source_data: {
            company,
            rate: null,
            type: 'fixed',
            min: null,
            max: null,
            description: desc,
            overview: desc,
            module: mod,
          },
        });
      }
    }

    return makeSuccessResult(candidates, 'html', firstStatus || 200, startedAt);
  } catch (err) {
    return makeErrorResult(startedAt, null, err instanceof Error ? err.message : 'ProBlogger crawl failed');
  }
}

// ============================================================================
// 16. WELLFOUND — Multi-Role Next.js Apollo SSR (~250-350+ live startup roles)
// Fetches /jobs (JobListing) + targeted M1-M6 /role/r/* pages (JobListingSearchResult)
// ============================================================================

const WELLFOUND_FEED_URLS = [
  'https://wellfound.com/jobs',
  'https://wellfound.com/role/r/software-engineer',
  'https://wellfound.com/role/r/frontend-engineer',
  'https://wellfound.com/role/r/full-stack-engineer',
  'https://wellfound.com/role/r/designer',
  'https://wellfound.com/role/r/product-designer',
  'https://wellfound.com/role/r/graphic-designer',
  'https://wellfound.com/role/r/marketing',
  'https://wellfound.com/role/r/sales',
  'https://wellfound.com/role/r/machine-learning-engineer',
  'https://wellfound.com/role/r/data-scientist',
];

export async function crawlWellfoundWithDiagnostics(): Promise<CrawlResult> {
  const startedAt = Date.now();
  try {
    let firstStatus: number | null = null;
    let firstBlock: string | null = null;

    const pages = await Promise.all(
      WELLFOUND_FEED_URLS.map(async (url, idx) => {
        try {
          const res = await fetchWithTimeout(url, {}, 10000);
          const html = await res.text().catch(() => '');
          if (idx === 0) {
            firstStatus = res.status;
            const blk = detectSecurityBlock(res.status, html);
            if (blk.blocked) firstBlock = blk.reason || null;
          }
          if (!res.ok) return null;
          const ndMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
          if (!ndMatch) return null;
          return JSON.parse(ndMatch[1]);
        } catch {
          return null;
        }
      })
    );

    if (firstStatus && firstStatus >= 400 && pages.every((p) => !p)) {
      return makeErrorResult(startedAt, firstStatus, `Wellfound HTTP ${firstStatus}`, firstBlock);
    }

    const seen = new Set<string>();
    const candidates: SourceCandidate[] = [];

    for (const nd of pages) {
      if (!nd) continue;
      const apollo: Record<string, any> = nd?.props?.pageProps?.apolloState?.data || {};

      // Build reverse map from JobListingSearchResult ref -> parent StartupResult name
      const jobRefToStartupName = new Map<string, string>();
      for (const [k, v] of Object.entries(apollo)) {
        if (k.startsWith('StartupResult:') && v?.name && Array.isArray(v.highlightedJobListings)) {
          for (const refObj of v.highlightedJobListings) {
            if (refObj?.__ref) {
              jobRefToStartupName.set(refObj.__ref, String(v.name));
            }
          }
        }
      }

      for (const [key, val] of Object.entries(apollo)) {
        const isListing = /^JobListing:\d+$/.test(key) || /^JobListingSearchResult:\d+$/.test(key);
        if (!isListing || !val?.id || !val?.title) continue;

        const extId = `WLF-${val.id}`;
        if (seen.has(extId)) continue;
        seen.add(extId);

        const title = String(val.title).trim();
        const slug = val.slug ? String(val.slug) : 'role';
        const originUrl = `https://wellfound.com/jobs/${val.id}-${slug}`;

        const startupRef = val.startup?.__ref;
        const startupObj = startupRef ? apollo[startupRef] : null;
        const company =
          (startupObj?.name ? String(startupObj.name) : null) ||
          jobRefToStartupName.get(key) ||
          'Wellfound Startup';

        const comp = val.compensation ? String(val.compensation).trim() : null;
        const postedAt = val.liveStartAt ? new Date(Number(val.liveStartAt) * 1000).toISOString().slice(0, 10) : null;
        const locs = Array.isArray(val.locationNames) && val.locationNames.length > 0 ? val.locationNames.join(', ') : 'Remote';
        const roleLabel =
          (val.primaryRoleTitle ? String(val.primaryRoleTitle) : '') ||
          (val.primaryRole?.slug ? String(val.primaryRole.slug).replace(/-/g, ' ') : '');
        const jobType = val.jobType ? String(val.jobType) : 'startup role';
        const desc = `${title} (${roleLabel || jobType}) at ${company} (${val.remote ? 'Remote' : locs})${comp ? ` · Compensation: ${comp}` : ''}.`;
        const mod = inferModule(`${title} ${roleLabel}`, 'M4');

        candidates.push({
          external_gig_id: extId,
          title,
          origin_url: originUrl,
          raw_html: `<div class="wellfound-gig"><h1>${title}</h1><div class="company">${company}</div>${comp ? `<div class="rate">${comp}</div>` : ''}<p>${desc}</p></div>`,
          source_data: {
            company,
            rate: comp,
            type: comp ? 'fixed' : null,
            min: null,
            max: null,
            skills: roleLabel ? [roleLabel] : [],
            posted_at: postedAt,
            description: desc.slice(0, 260),
            overview: desc,
            module: mod,
          },
        });
      }
    }

    return makeSuccessResult(candidates, 'html', firstStatus || 200, startedAt);
  } catch (err) {
    return makeErrorResult(startedAt, null, err instanceof Error ? err.message : 'Wellfound crawl failed');
  }
}

// ============================================================================
// 17. INTERNSHALA (WFH / PART-TIME) — Paginated JSON-LD ItemList (~200 WFH roles)
// ============================================================================

export async function crawlInternshalaWithDiagnostics(): Promise<CrawlResult> {
  const startedAt = Date.now();
  try {
    let firstStatus: number | null = null;
    let firstBlock: string | null = null;

    const urls = [
      'https://internshala.com/internships/work-from-home-internships/',
      'https://internshala.com/internships/work-from-home-internships/page-2/',
      'https://internshala.com/internships/work-from-home-internships/page-3/',
      'https://internshala.com/internships/work-from-home-internships/page-4/',
      'https://internshala.com/internships/work-from-home-internships/page-5/',
    ];

    const htmlPages = await Promise.all(
      urls.map(async (url, idx) => {
        try {
          const res = await fetchWithTimeout(url);
          const html = await res.text().catch(() => '');
          if (idx === 0) {
            firstStatus = res.status;
            if (!res.ok) {
              const blk = detectSecurityBlock(res.status, html);
              if (blk.blocked) firstBlock = blk.reason || null;
            }
          }
          return res.ok ? html : '';
        } catch {
          return '';
        }
      })
    );

    if (firstStatus && firstStatus >= 400 && htmlPages.every((h) => !h)) {
      return makeErrorResult(startedAt, firstStatus, `Internshala HTTP ${firstStatus}`, firstBlock);
    }

    const seen = new Set<string>();
    const candidates: SourceCandidate[] = [];

    for (const html of htmlPages) {
      if (!html) continue;
      const ldMatches = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
      for (const lm of ldMatches) {
        try {
          const parsed = JSON.parse(lm[1].trim());
          if (parsed?.['@type'] === 'ItemList' && Array.isArray(parsed.itemListElement)) {
            for (const el of parsed.itemListElement) {
              if (!el?.name || !el?.url) continue;
              const originUrl = String(el.url).split('?')[0];
              const idMatch = originUrl.match(/(\d{6,})$/);
              const extId = idMatch ? `INT-${idMatch[1].slice(-8)}` : `INT-${hashId(originUrl)}`;
              if (seen.has(extId)) continue;
              seen.add(extId);

              const title = decodeHtml(String(el.name));
              const atMatch = originUrl.match(/-at-([a-z0-9-]+?)\d+$/i);
              const company = atMatch
                ? atMatch[1]
                    .split('-')
                    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
                    .join(' ')
                : 'Internshala Employer';
              const desc = `${title} at ${company}. Work-from-home / part-time project opportunity listed on Internshala.`;
              const mod = inferModule(title, 'M5');

              candidates.push({
                external_gig_id: extId,
                title,
                origin_url: originUrl,
                raw_html: `<div class="internshala-gig"><h1>${title}</h1><div class="company">${company}</div><p>${desc}</p></div>`,
                source_data: {
                  company,
                  rate: null,
                  type: 'monthly',
                  min: null,
                  max: null,
                  currency: 'INR',
                  level: 'Beginner',
                  description: desc,
                  overview: desc,
                  module: mod,
                },
              });
            }
          }
        } catch {
          // ignore non-ItemList JSON-LD blocks
        }
      }
    }

    return makeSuccessResult(candidates, 'html', firstStatus || 200, startedAt);
  } catch (err) {
    return makeErrorResult(startedAt, null, err instanceof Error ? err.message : 'Internshala crawl failed');
  }
}
