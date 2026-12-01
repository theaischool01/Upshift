import Fastify from 'fastify';

// Development helper (never used in production): pretends to be the Groq and Gemini APIs and a tiny job board,
// so the whole sourcing flow can be demonstrated and tested without API keys or touching real websites.
//   MOCK_AI_PORT=4100   GROQ_BASE_URL=http://localhost:4100/openai/v1   GEMINI_BASE_URL=http://localhost:4100/v1beta
//   SOURCING_ALLOW_PRIVATE_HOSTS=true   (demo only: lets the server visit this local job board)
const PORT = Number(process.env.MOCK_AI_PORT ?? 4100);
const BASE = process.env.MOCK_BASE ?? `http://localhost:${PORT}`;
const app = Fastify();

const page = (title: string, body: string) => `<!doctype html><html><head><title>${title} | Mock Jobs</title></head><body><h1>${title}</h1><p>Remote contract work.</p>${body}</body></html>`;
const OPEN = '<p>We are accepting applications for this role.</p><a href="/apply">Apply now</a>';
const jobs: Record<string, { html: string; status?: number; redirect?: string }> = {
  'open-reels': { html: page('AI Reels Editor', `<p>Pay: $45 / hr. Posted on 1 November 2026.</p>${OPEN}`) },
  'open-dev': { html: page('AI Application Developer', OPEN) }, // page shows NO pay and NO date
  'closed-annotator': { html: page('Data Annotation Specialist', '<p>This position has been filled and is no longer accepting applications.</p>') },
  'paused-marketer': { html: page('AI Growth Marketer', '<p>Applications are temporarily paused. Please check back later.</p>') },
  'login-designer': { html: '<html><body><h1>Sign in</h1><p>Please log in to view this opportunity.</p></body></html>' },
  'gone': { html: '<h1>Gone</h1>', status: 410 },
  'redir-open': { html: '', status: 302, redirect: `${BASE}/jobs/open-reels` },
  'redir-internal': { html: '', status: 302, redirect: 'http://127.0.0.1:4000/health' }, // public page that bounces to an internal address
};
app.get('/robots.txt', async (_q, r) => r.type('text/plain').send('User-agent: *\nAllow: /jobs/\n'));
app.get('/jobs/:slug', async (q, r) => {
  const j = jobs[(q.params as { slug: string }).slug];
  if (!j) return r.code(404).type('text/html').send('<h1>Not found</h1>');
  if (j.redirect) return r.code(j.status ?? 302).header('location', j.redirect).send('');
  return r.code(j.status ?? 200).type('text/html').send(j.html);
});

const T: Record<string, string> = { 'open-reels': 'AI Reels Editor', 'open-dev': 'AI Application Developer', 'closed-annotator': 'Data Annotation Specialist', 'paused-marketer': 'AI Growth Marketer',
  'login-designer': 'AI Visual Designer', 'gone': 'Automation Engineer', 'redir-open': 'AI Reels Editor (redirect)', 'redir-internal': 'AI Support Agent Builder' };
const gig = (slug: string, extra: Record<string, unknown> = {}) => ({
  title: T[slug], url: `${BASE}/jobs/${slug}`, payment_amount: null, compensation_type: null, min_amount: null, max_amount: null, currency: null, posted_at: null,
  short_description: `${T[slug]}: remote contract role.`, overview: `Mock listing for ${T[slug]}.`, responsibilities: ['Do the work'], deliverables: [], requirements: [], proof_spec: [], ...extra,
});

// Groq-shaped reply (OpenAI-compatible chat completion from a compound model; pages read are in executed_tools)
app.post('/openai/v1/chat/completions', async () => {
  const gigs = [
    gig('open-reels', { payment_amount: '$45 / hr', compensation_type: 'hourly', min_amount: 45, max_amount: 45, currency: 'USD', posted_at: '2026-11-01' }), // true on the page
    gig('open-dev', { payment_amount: '$999 / hr', compensation_type: 'hourly', min_amount: 999, max_amount: 999, currency: 'USD', posted_at: '2026-10-01', // NOT on the page: must be removed
      overview: 'Build apps. Questions to hiring.manager@corp.example or +1 415 555 0134.' }),
    gig('closed-annotator'), gig('paused-marketer'), gig('login-designer'), gig('gone'), gig('redir-internal'),
    { ...gig('open-dev'), title: 'Invented Job', url: 'https://203.0.113.9/jobs/999' },           // never searched => rejected
    { ...gig('open-dev'), title: 'Metadata Probe', url: 'http://169.254.169.254/latest/meta-data/' },        // internal address => rejected
  ];
  const results = [...Object.keys(jobs), ].map((s) => ({ title: T[s], url: `${BASE}/jobs/${s}`, content: '...', score: 0.9 })).concat([{ title: 'meta', url: 'http://169.254.169.254/latest/meta-data/', content: '', score: 0.1 }]);
  return { choices: [{ message: { role: 'assistant', content: JSON.stringify({ gigs }), executed_tools: [{ type: 'search', arguments: '{"query":"AI freelance gigs"}', search_results: { results } }] } }] };
});

// Gemini-shaped reply (grounding uri is a redirect, the title is the site)
app.post('/v1beta/models/:model', async () => {
  const gigs = [gig('open-reels', { payment_amount: '$45 / hr' }), // same page Groq found => known, not a second gig
    { ...gig('open-dev'), url: `${BASE}/jobs/open-dev?utm_source=gemini` }]; // tracking parameter: still the same page
  const host = new URL(BASE).hostname;
  return { candidates: [{ content: { parts: [{ text: 'Here you go:\n' + JSON.stringify({ gigs }) }] },
    groundingMetadata: { webSearchQueries: ['ai freelance gigs'], groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc', title: host } }] } }] };
});

await app.listen({ host: '0.0.0.0', port: PORT });
console.log(`Mock AI + job board on ${BASE} (port ${PORT})`);
