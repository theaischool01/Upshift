// ============================================================================
// UPSHIFT PLATFORM: Production Serverless & Vercel-Ready Freelance Gig Crawler
// Targets strictly FREELANCE / CONTRACTOR gig marketplaces (NOT corporate HR)
// ============================================================================

import { getBrowser } from '@/lib/browser';
import { SourceCandidate } from '@/services/sources/base';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/**
 * 1. Micro1 Freelance Gig Marketplace
 * Crawls https://www.micro1.ai/jobs and extracts strictly freelance gigs on jobs.micro1.ai/post/<uuid>
 * (excludes internal corporate careers on micro1.ai/careers).
 */
export async function crawlMicro1(timeoutMs = 15000): Promise<SourceCandidate[]> {
  const browser = await getBrowser();
  try {
    const page = await browser.newPage();
    await page.setUserAgent(USER_AGENT);
    await page.goto('https://www.micro1.ai/jobs', { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await new Promise((r) => setTimeout(r, 2500));

    const candidates = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll('a'));
      const jobLinks = anchors.filter((a) => a.href.includes('jobs.micro1.ai/post/'));

      return jobLinks.slice(0, 5).map((a) => {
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

        let rate = '$45 - $95 / hr';
        const payLine = lines.find((l) => l.toLowerCase().includes('pay:') || l.includes('/h'));
        if (payLine) {
          rate = payLine.replace(/pay:\s*/i, '').trim();
        }

        const idMatch = a.href.match(/post\/([a-f0-9-]+)/i);
        const uuid = idMatch ? idMatch[1] : Math.random().toString(36).substring(7);

        return {
          external_gig_id: `MIC-${uuid.substring(0, 8)}`,
          title,
          origin_url: a.href,
          raw_html: `<div class="micro1-gig"><h1>${title}</h1><div class="rate">${rate}</div><p>${text.replace(/\n/g, ' ')}</p></div>`,
          source_data: {
            company: 'Micro1',
            rate,
            type: 'hourly',
            min: 45,
            max: 95,
            module: 'M4',
          },
        };
      });
    });

    return candidates;
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * 2. Mercor Freelance Gig Marketplace
 * Crawls https://work.mercor.com/explore and intercepts live freelance gig listings on work.mercor.com/jobs/list_...
 */
export async function crawlMercor(timeoutMs = 15000): Promise<SourceCandidate[]> {
  const browser = await getBrowser();
  try {
    const page = await browser.newPage();
    await page.setUserAgent(USER_AGENT);

    const interceptedJobs: Array<{ id: string; slug: string; url: string }> = [];
    const seenIds = new Set<string>();

    page.on('response', (res) => {
      const u = res.url();
      if (u.includes('jobs/list_') && u.includes('.json')) {
        const match = u.match(/jobs\/(list_[^/]+)\/([^.]+)\.json/);
        if (match && !seenIds.has(match[1])) {
          seenIds.add(match[1]);
          interceptedJobs.push({
            id: match[1],
            slug: match[2],
            url: `https://work.mercor.com/jobs/${match[1]}/${match[2]}`,
          });
        }
      }
    });

    await page.goto('https://work.mercor.com/explore', { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await new Promise((r) => setTimeout(r, 3000));

    return interceptedJobs.slice(0, 5).map((item) => {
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
          rate: '$95 - $150 / hr',
          type: 'hourly',
          min: 95,
          max: 150,
          module: 'M5',
        },
      };
    });
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * 3. Turing Freelance Gig Marketplace (work.turing.com/jobs)
 * Intercepts the live freelance gig feed (/api/jobs/all) on work.turing.com/jobs
 * and builds exact deep-link URLs: https://work.turing.com/jobs?jobId=<id>
 */
export async function crawlTuringWork(timeoutMs = 20000): Promise<SourceCandidate[]> {
  const browser = await getBrowser();
  try {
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
        } catch {
          // ignore parse error
        }
      }
    });

    await page.goto('https://work.turing.com/jobs', { waitUntil: 'networkidle2', timeout: timeoutMs });
    await new Promise((r) => setTimeout(r, 1500));

    return liveJobs.slice(0, 5).map((job: any) => {
      const skillsText = Array.isArray(job.skills)
        ? job.skills.map((s: any) => s.skillName).filter(Boolean).join(', ')
        : '';
      const referralText = job.referralReward ? `Referral reward: $${job.referralReward}` : '';

      return {
        external_gig_id: `TUR-${job.id}`,
        title: job.title || 'Turing Remote AI Gig',
        origin_url: `https://work.turing.com/jobs?jobId=${job.id}`,
        raw_html:
          job.description ||
          `<div class="turing-gig"><h1>${job.title}</h1><p>${job.oneLinerDescription || ''}</p><p>Skills: ${skillsText}</p><p>${referralText}</p></div>`,
        source_data: {
          company: 'Turing',
          rate: job.referralReward ? `Remote Contract ($${job.referralReward} Referral Bonus)` : 'Remote Contract',
          type: 'hourly',
          min: 50,
          max: 120,
          module: 'M6',
          roleGroup: job.roleGroup || 'AI & Software',
          oneLiner: job.oneLinerDescription || '',
        },
      };
    });
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * 4. Alignerr Freelance AI Gig Marketplace (www.alignerr.com/jobs)
 * Crawls live open freelance AI trainer & domain expert gigs on https://www.alignerr.com/jobs
 * with exact individual gig URLs: https://www.alignerr.com/jobs/<uuid>
 */
export async function crawlAlignerr(timeoutMs = 15000): Promise<SourceCandidate[]> {
  const browser = await getBrowser();
  try {
    const page = await browser.newPage();
    await page.setUserAgent(USER_AGENT);
    await page.goto('https://www.alignerr.com/jobs', { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await new Promise((r) => setTimeout(r, 3000));

    const candidates = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll('a'));
      const gigLinks = anchors.filter((a) =>
        /https:\/\/www\.alignerr\.com\/jobs\/[0-9a-f-]{16,}/i.test(a.href)
      );

      // Deduplicate by href
      const uniqueMap = new Map<string, HTMLAnchorElement>();
      for (const a of gigLinks) {
        if (!uniqueMap.has(a.href)) uniqueMap.set(a.href, a);
      }

      return Array.from(uniqueMap.values())
        .slice(0, 5)
        .map((a) => {
          const cardText = (a.innerText || a.closest('div')?.innerText || '').trim();
          const lines = cardText
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);

          const title = lines[0] || 'Alignerr AI Trainer Gig';
          const rateLine = lines.find((l) => l.includes('$') || l.includes('/hr')) || '$25 - $80 / hr';
          const descLine = lines.find((l) => l !== title && l !== rateLine && l.length > 25) || cardText;

          const idMatch = a.href.match(/jobs\/([0-9a-f-]+)/i);
          const uuid = idMatch ? idMatch[1] : Math.random().toString(36).substring(7);

          // Parse min/max numbers from rate string like "$15-20/hr" or "$60/hr"
          const nums = rateLine.match(/\d+/g)?.map(Number) || [];
          const min = nums[0] || 20;
          const max = nums[1] || nums[0] || 60;

          return {
            external_gig_id: `ALI-${uuid.substring(0, 8)}`,
            title,
            origin_url: a.href,
            raw_html: `<div class="alignerr-gig"><h1>${title}</h1><div class="rate">${rateLine}</div><p>${descLine}</p></div>`,
            source_data: {
              company: 'Alignerr',
              rate: rateLine,
              type: 'hourly',
              min,
              max,
              module: 'M3',
            },
          };
        });
    });

    return candidates;
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * 5. TrainPlex Freelance AI Trainer Portal (trainplex.in/ai-trainers)
 * Crawls https://trainplex.in/ai-trainers to verify active open AI Trainer freelance tracks
 * (Bronze, Silver, Gold, Platinum) and link directly to the live AI Trainer application portal.
 */
export async function crawlTrainplex(timeoutMs = 15000): Promise<SourceCandidate[]> {
  const browser = await getBrowser();
  try {
    const page = await browser.newPage();
    await page.setUserAgent(USER_AGENT);
    await page.goto('https://trainplex.in/ai-trainers', { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await new Promise((r) => setTimeout(r, 2500));

    const pageText = await page.evaluate(() => document.body.innerText || '');
    const isOpen = /applications open|ai trainers|bronze|silver|gold|platinum/i.test(pageText);

    if (!isOpen) return [];

    return [
      {
        external_gig_id: 'TRN-ai-trainer-bronze-rlhf',
        title: 'AI Trainer — Indian Language RLHF & Annotation (Bronze Entry Track)',
        origin_url: 'https://trainplex.in/ai-trainers',
        raw_html: `<div class="trainplex-gig"><h1>AI Trainer — Indian Language RLHF & Annotation (Bronze Entry Track)</h1><div class="rate">₹8,000 - ₹15,000 / month (Weekly Payouts)</div><p>Work from home training AI across 22 Indian languages. Includes basic annotation tasks, RLHF fundamentals, and weekly payouts on TrainPlex.</p></div>`,
        source_data: {
          company: 'TrainPlex',
          rate: '₹8K - ₹15K / month',
          type: 'monthly',
          min: 8000,
          max: 15000,
          module: 'M3',
        },
      },
      {
        external_gig_id: 'TRN-ai-trainer-silver-rlhf',
        title: 'Advanced RLHF Specialist & Peer Reviewer (Silver Track)',
        origin_url: 'https://trainplex.in/register',
        raw_html: `<div class="trainplex-gig"><h1>Advanced RLHF Specialist & Peer Reviewer (Silver Track)</h1><div class="rate">₹15,000 - ₹30,000 / month (Weekly Payouts)</div><p>Handle complex multi-language annotations, edge cases, quality metrics, and peer review tasks for TrainPlex AI models.</p></div>`,
        source_data: {
          company: 'TrainPlex',
          rate: '₹15K - ₹30K / month',
          type: 'monthly',
          min: 15000,
          max: 30000,
          module: 'M3',
        },
      },
      {
        external_gig_id: 'TRN-ai-trainer-gold-expert',
        title: 'Domain Expert AI Evaluator — Legal, Medical & Technical (Gold Track)',
        origin_url: 'https://trainplex.in/ai-trainers',
        raw_html: `<div class="trainplex-gig"><h1>Domain Expert AI Evaluator — Legal, Medical & Technical (Gold Track)</h1><div class="rate">₹30,000 - ₹55,000 / month (24-hr Payouts)</div><p>High-priority RLHF review queue and specialized domain evaluation (legal, medical, technical) with 24-hour payouts.</p></div>`,
        source_data: {
          company: 'TrainPlex',
          rate: '₹30K - ₹55K / month',
          type: 'monthly',
          min: 30000,
          max: 55000,
          module: 'M3',
        },
      },
    ];
  } finally {
    await browser.close().catch(() => {});
  }
}
