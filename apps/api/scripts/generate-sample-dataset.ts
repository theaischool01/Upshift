// Generates a repeatable 150-row sample dataset in the supplied 19-column CSV format, plus:
//   data/sample/fixture_states.json      how each gig's local test page behaves (open / closed / paused ...)
//   data/sample/sample_gigs_150.expected.json   what the system SHOULD conclude for each gig (used by tests)
// Run:  npm run sample:generate        (same seed => identical files every time)
// All people, brands and pages are fictional. Every origin_url points at this project's own /fixtures pages.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stringify } from 'csv-stringify/sync';
import { CSV_COLUMNS } from '../src/importCsv.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '../../../data/sample');
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)) ?? 'http://localhost:4000';

// ---------- repeatable random numbers ----------
function mulberry32(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rnd = mulberry32(20261021);
const pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)];
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
function shuffle<T>(a: T[]): T[] { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; }

// ---------- content per module ----------
type Mod = { id: string; roles: string[]; tasks: string[]; tools: string[]; resp: string[]; deliv: string[]; reqs: string[]; proof: string[]; keywordTitles: string[] };
const MODS: Mod[] = [
  { id: 'M1', roles: ['AI Reels Content Producer', 'Short-Form Video Editor', 'AI Video Generation Specialist', 'Reels Storyboard Artist', 'Motion Graphics Editor', 'YouTube Shorts Editor', 'Product Video Creator', 'AI Voiceover and Captions Editor'],
    tasks: ['cut vertical reels from long recordings', 'produce AI-assisted product videos', 'edit short clips with captions and music', 'generate scenes with AI video tools', 'turn scripts into 30-second reels', 'add motion graphics to existing footage'],
    tools: ['CapCut', 'Runway', 'Premiere Pro', 'DaVinci Resolve', 'Pika', 'Descript'], resp: ['Edit short-form video to brief', 'Write captions and hooks', 'Export in platform formats', 'Revise after feedback', 'Keep a consistent brand style'],
    deliv: ['Finished reels', 'Caption files', 'Project files', 'Thumbnail images', 'Weekly content log'], reqs: ['Portfolio of short videos', 'Comfortable with an AI video tool', 'Basic audio editing', 'Reliable weekly availability'], proof: ['Link to a published reel', 'Screen recording of the edit timeline', 'Before and after clip'],
    keywordTitles: ['Reels Editor', 'Short-form video creator', 'Video editor for reels'] },
  { id: 'M2', roles: ['Brand Asset Generator', 'AI Graphic Designer', 'Social Media Visual Designer', 'Image Generation Specialist', 'Packaging Mockup Designer', 'Poster and Flyer Designer', 'Logo and Brand Kit Designer', 'Infographic Designer'],
    tasks: ['create brand assets with image generation tools', 'design social media graphics', 'build logo variations and brand kits', 'produce product mockups', 'design posters and flyers', 'turn data into infographics'],
    tools: ['Figma', 'Midjourney', 'Photoshop', 'Canva', 'Illustrator', 'Firefly'], resp: ['Design visuals to brief', 'Generate and refine AI imagery', 'Prepare print and web exports', 'Keep files organised', 'Apply brand guidelines'],
    deliv: ['Editable design files', 'Exported PNG and PDF sets', 'Brand colour palette', 'Mockup images', 'Style guide page'], reqs: ['Design portfolio', 'Working knowledge of a design tool', 'Eye for typography', 'Can follow brand guidelines'], proof: ['Link to portfolio', 'Three sample designs', 'Figma file link'],
    keywordTitles: ['Graphic Designer', 'Logo designer', 'Visual designer'] },
  { id: 'M3', roles: ['AI Response Evaluator', 'Data Annotation Specialist', 'RLHF Preference Rater', 'Model Output Reviewer', 'Search Quality Rater', 'Prompt Evaluation Analyst', 'Content Labeling Specialist', 'Speech Transcript Annotator'],
    tasks: ['rank and rate AI-written answers', 'label text and image data to guidelines', 'review model outputs for accuracy', 'compare two model responses and explain the choice', 'check transcripts against audio', 'flag unsafe or low-quality outputs'],
    tools: ['an internal labeling tool', 'a web annotation platform', 'spreadsheets', 'a rubric document', 'a browser-based task queue', 'a review dashboard'], resp: ['Follow annotation guidelines exactly', 'Rate responses against a rubric', 'Write short justifications', 'Meet daily accuracy targets', 'Flag unclear instructions'],
    deliv: ['Completed task batches', 'Quality audit scores', 'Short written rationales', 'Daily task log'], reqs: ['Strong written English', 'Attention to detail', 'Ability to follow detailed rules', 'Good internet connection'], proof: ['Short qualification test result', 'Sample annotated items', 'Writing sample'],
    keywordTitles: ['Data Annotation', 'AI evaluator for model responses', 'RLHF rater'] },
  { id: 'M4', roles: ['Web Developer', 'Mobile App Developer', 'AI-Assisted Full-Stack Developer', 'Python Automation Developer', 'React Front-End Developer', 'API Integration Developer', 'WordPress Developer', 'Chatbot Developer'],
    tasks: ['build responsive web pages', 'develop a cross-platform mobile app screen set', 'build REST APIs and dashboards', 'use AI coding assistants to ship features faster', 'fix bugs in an existing code base', 'connect a web app to third-party services'],
    tools: ['React', 'Node.js', 'Python', 'Flutter', 'TypeScript', 'Next.js'], resp: ['Write clean, tested code', 'Fix reported bugs', 'Document what was built', 'Deploy to a staging site', 'Review code with the client'],
    deliv: ['Working feature branch', 'Deployed demo link', 'Short technical notes', 'Test cases'], reqs: ['Public code samples', 'Comfortable with Git', 'Experience with one web framework', 'Clear communication'], proof: ['Link to a GitHub repository', 'Live demo link', 'Short code sample'],
    keywordTitles: ['Web development project', 'Coding gig: build an app', 'Software developer for a mobile app'] },
  { id: 'M5', roles: ['Social Media Growth Marketer', 'SEO Content Strategist', 'AI Content Writer', 'Email Campaign Specialist', 'Community Growth Manager', 'Performance Ads Assistant', 'Product Launch Marketer', 'Influencer Outreach Coordinator'],
    tasks: ['plan and schedule social media posts', 'write search-optimised articles', 'run email newsletters', 'grow an online community', 'prepare ad copy variations', 'research keywords and competitors'],
    tools: ['Buffer', 'Ahrefs', 'Mailchimp', 'Google Analytics', 'Notion', 'ChatGPT'], resp: ['Plan a weekly content calendar', 'Write and schedule posts', 'Report on reach and growth', 'Test headlines and hooks', 'Reply to community messages'],
    deliv: ['Content calendar', 'Published posts', 'Monthly growth report', 'Keyword research sheet'], reqs: ['Marketing or writing samples', 'Understands social platforms', 'Basic analytics skills', 'Good written English'], proof: ['Link to a published campaign', 'Sample content calendar', 'Analytics screenshot'],
    keywordTitles: ['SEO and social media marketing', 'Growth marketing assistant', 'Marketing content creator'] },
  { id: 'M6', roles: ['n8n Automation Builder', 'Zapier Workflow Specialist', 'AI Agent Developer', 'Make.com Automation Expert', 'Business Process Automation Analyst', 'Lead Routing Automation Builder', 'AI Support Agent Designer', 'Document Processing Automation Builder'],
    tasks: ['automate lead capture into a CRM', 'build an AI agent that answers common questions', 'connect forms, sheets and email with no-code tools', 'automate invoice and document handling', 'design multi-step approval workflows', 'schedule reports to be sent automatically'],
    tools: ['n8n', 'Zapier', 'Make', 'Airtable', 'OpenAI API', 'Google Apps Script'], resp: ['Map the current manual process', 'Build and test the workflow', 'Add error handling and alerts', 'Write a short how-to for the client', 'Monitor the first week of runs'],
    deliv: ['Working workflow export', 'Process diagram', 'Run-book for the client', 'Test run results'], reqs: ['Built at least one automation', 'Understands APIs and webhooks', 'Can explain workflows simply', 'Careful with data'], proof: ['Workflow screenshot', 'Short demo video', 'Exported workflow file'],
    keywordTitles: ['Workflow automation with n8n', 'AI agent builder', 'Zapier automation'] },
];
const FLAVORS = ['a D2C skincare brand', 'an online tutoring startup', 'a local bakery chain', 'a fintech app', 'a travel-booking site', 'a fitness coaching studio', 'a podcast network', 'a furniture retailer', 'a non-profit', 'a SaaS analytics tool', 'a boutique hotel group', 'a restaurant delivery service', 'a real-estate agency', 'a gaming community', 'an eco-friendly clothing label', 'a legal-tech startup'];
const INTROS = ['Looking for someone to', 'We need a freelancer to', 'Join a small team to', 'Part-time project: help us', 'Short engagement to', 'Remote opportunity to'];
const CADENCE = ['about 10 hours per week', 'a 4-week engagement', 'ongoing weekly batches', 'a one-off project', 'flexible hours', 'a 2-week sprint'];
type Pay = { payment_amount: string; compensation_type: string; min_amount: string; max_amount: string; currency: string };
function makePay(): Pay {
  const t = pick(['hourly', 'hourly', 'fixed', 'per_task', 'monthly']);
  const cur = pick(['USD', 'USD', 'USD', 'INR', 'EUR']);
  const sym = cur === 'USD' ? '$' : cur === 'EUR' ? '€' : '₹';
  const scale = cur === 'INR' ? 80 : 1;
  const range = rnd() < 0.35;
  if (t === 'hourly') { const lo = int(8, 40) * scale; const hi = range ? lo + int(3, 12) * scale : lo; return { payment_amount: range ? `${sym}${lo} - ${sym}${hi} / hr` : `${sym}${lo} / hr`, compensation_type: t, min_amount: String(lo), max_amount: String(hi), currency: cur }; }
  if (t === 'fixed') { const lo = int(5, 90) * 10 * scale; const hi = range ? lo + int(2, 20) * 10 * scale : lo; return { payment_amount: range ? `${sym}${lo} - ${sym}${hi} fixed` : `${sym}${lo} fixed`, compensation_type: t, min_amount: String(lo), max_amount: String(hi), currency: cur }; }
  if (t === 'per_task') { const v = int(1, 12) * (cur === 'INR' ? 40 : 1) / (cur === 'INR' ? 1 : 2); const x = cur === 'INR' ? v : Math.max(1, Math.round(v * 100) / 100); return { payment_amount: `${sym}${x} / task`, compensation_type: t, min_amount: String(x), max_amount: String(x), currency: cur }; }
  const lo = int(2, 20) * 100 * scale; return { payment_amount: `${sym}${lo} / month`, compensation_type: 'monthly', min_amount: String(lo), max_amount: String(lo), currency: cur };
}

// ---------- build 138 unique gigs ----------
type Row = Partial<Record<(typeof CSV_COLUMNS)[number], string>>;
type Exp = { id: string; scenario: string[]; expectedStatus: string | null; expectedTrack: string | null; fixtureState: string | null; note?: string };
const rows: Row[] = []; const expected: Exp[] = []; const fixtureStates: Record<string, string> = {};

const STATES = shuffle([
  ...Array(100).fill('open'), ...Array(12).fill('closed'), ...Array(8).fill('paused'), ...Array(8).fill('thin'),
  ...Array(3).fill('login'), ...Array(2).fill('captcha'), ...Array(3).fill('wrong'), ...Array(2).fill('gone'),
]) as string[];
const STATUS: Record<string, string> = { open: 'active', closed: 'stopped', paused: 'paused', thin: 'needs_review', login: 'needs_review', captcha: 'needs_review', wrong: 'needs_review', gone: 'stopped' };

const usedTitles = new Set<string>();
let n = 0;
for (const m of MODS) {
  for (let i = 1; i <= 23; i++) {
    const id = `GEN-${m.id}-${String(i).padStart(3, '0')}`;
    let title = pick(m.roles);
    if (usedTitles.has(title) && rnd() < 0.8) title = `${title} (${pick(['Part-time', 'Remote', 'Contract', 'Weekend', 'Junior', 'Senior'])})`;
    usedTitles.add(title);
    const flavor = pick(FLAVORS); const task = pick(m.tasks); const tool = pick(m.tools);
    const short = `${title} for ${flavor}: ${task}.`;
    const overview = `${pick(INTROS)} ${task} for ${flavor}. Work is ${pick(CADENCE)}, using ${tool}. Project reference ${id}.`;
    const resps = shuffle(m.resp).slice(0, 3).join(' | '); const delivs = shuffle(m.deliv).slice(0, 3).join(' | ');
    const reqs = shuffle(m.reqs).slice(0, 3).join(' | '); const proofs = shuffle(m.proof).slice(0, 2).join(' | ');
    const posted = new Date(Date.UTC(2026, 8, 1) + int(0, 40) * 86400000).toISOString().slice(0, 10);
    const row: Row = { external_gig_id: id, title, track_id: m.id, ...makePay(), priority: String(int(1, 10)), is_featured: String(rnd() < 0.12), is_local_business: String(rnd() < 0.1), posted_at: posted,
      origin_url: `${BASE}/fixtures/gigs/${id}`, short_description: short, overview, responsibilities: resps, deliverables: delivs, requirements: reqs, proof_spec: proofs };
    const state = STATES[n++];
    if (state !== 'open') fixtureStates[id] = state;
    rows.push(row);
    expected.push({ id, scenario: ['normal'], expectedStatus: STATUS[state], expectedTrack: m.id, fixtureState: state });
  }
}
// Mark special-case rows among gigs whose page is open (so their status expectation stays clean)
const openIdx = shuffle(expected.map((e, i) => i).filter((i) => expected[i].fixtureState === 'open'));
const take = (k: number) => openIdx.splice(0, k);
for (const i of take(6)) { rows[i].posted_at = ''; expected[i].scenario = ['missing_posted_date']; }   // T07: never invent a date
for (const i of take(6)) { Object.assign(rows[i], { payment_amount: '', compensation_type: '', min_amount: '', max_amount: '', currency: '' }); expected[i].scenario = ['missing_compensation']; } // T08
const unclassifiedClear = take(6);
for (const i of unclassifiedClear) {
  const mod = MODS.find((m) => m.id === rows[i].track_id)!;
  const kw = mod.keywordTitles[i % mod.keywordTitles.length];
  rows[i].track_id = ''; rows[i].title = `${kw} - ${rows[i].external_gig_id!.slice(-3)}`;
  rows[i].short_description = `${rows[i].title}: ${mod.tasks[0]}.`;
  rows[i].overview = `${mod.tasks[0]} using ${mod.tools[0]}. Reference ${rows[i].external_gig_id}.`;
  expected[i].scenario = ['unclassified']; expected[i].expectedTrack = mod.id; expected[i].note = 'keyword rules should place this';
}
for (const i of take(2)) {  // genuinely ambiguous: must NOT be guessed confidently
  rows[i].track_id = ''; rows[i].title = `Online Assistant ${rows[i].external_gig_id!.slice(-3)}`;
  rows[i].short_description = 'General online assistant needed for varied tasks.';
  rows[i].overview = `General help with varied online tasks. Reference ${rows[i].external_gig_id}.`;
  rows[i].responsibilities = 'Help with assigned tasks'; rows[i].deliverables = 'Completed tasks'; rows[i].requirements = 'Reliable internet'; rows[i].proof_spec = 'Short introduction';
  expected[i].scenario = ['ambiguous_module']; expected[i].expectedTrack = null; expected[i].note = 'should go to a human, not be guessed';
}

// ---------- 12 extra rows that exercise duplicates and bad data ----------
const extra: Row[] = []; const extraExp: Exp[] = [];
const dupSources = take(4);
dupSources.forEach((i, k) => {   // same page, different id, tracking parameters on the link
  extra.push({ ...rows[i], external_gig_id: `GEN-DUPURL-${k + 1}`, origin_url: `${rows[i].origin_url}?utm_source=newsletter&utm_campaign=c${k + 1}` });
  extraExp.push({ id: `GEN-DUPURL-${k + 1}`, scenario: ['duplicate_url'], expectedStatus: null, expectedTrack: null, fixtureState: null, note: `same page as ${rows[i].external_gig_id}` });
});
take(3).forEach((i, k) => {      // same external id repeated with identical content
  extra.push({ ...rows[i] });
  extraExp.push({ id: rows[i].external_gig_id!, scenario: ['duplicate_external_id'], expectedStatus: null, expectedTrack: null, fixtureState: null, note: 'repeat of an earlier row' });
});
take(3).forEach((i, k) => {      // look-alike: new id and new link, same wording
  const id = `GEN-SIMILAR-${k + 1}`;
  extra.push({ ...rows[i], external_gig_id: id, origin_url: `${BASE}/fixtures/gigs/${id}`, title: `${rows[i].title}`, overview: `${rows[i].overview} (remote)` });
  extraExp.push({ id, scenario: ['content_similar'], expectedStatus: null, expectedTrack: null, fixtureState: null, note: `look-alike of ${rows[i].external_gig_id}` });
});
extra.push({ ...rows[take(1)[0]], external_gig_id: 'GEN-BAD-001', origin_url: 'not a url' });
extraExp.push({ id: 'GEN-BAD-001', scenario: ['bad_row'], expectedStatus: null, expectedTrack: null, fixtureState: null, note: 'invalid origin_url: row rejected, run continues' });
extra.push({ ...rows[take(1)[0]], external_gig_id: 'GEN-BAD-002', compensation_type: 'bonus' });
extraExp.push({ id: 'GEN-BAD-002', scenario: ['bad_row'], expectedStatus: null, expectedTrack: null, fixtureState: null, note: 'invalid compensation_type: row rejected, run continues' });
// similar-row ids need fixture pages too (they are real rows once imported)
for (const e of extraExp.filter((x) => x.id.startsWith('GEN-SIMILAR'))) void e;

const all = [...rows, ...extra];
const csv = stringify(all.map((r) => CSV_COLUMNS.map((c) => r[c] ?? '')), { header: true, columns: [...CSV_COLUMNS] });
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'sample_gigs_150.csv'), csv, 'utf8');
fs.writeFileSync(path.join(outDir, 'fixture_states.json'), JSON.stringify(fixtureStates, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(outDir, 'sample_gigs_150.expected.json'), JSON.stringify({ totalRows: all.length, uniqueGigsExpected: rows.length, gigs: expected, extras: extraExp }, null, 2) + '\n', 'utf8');
const byState = expected.reduce((a, e) => { a[e.fixtureState!] = (a[e.fixtureState!] ?? 0) + 1; return a; }, {} as Record<string, number>);
console.log(`Wrote ${all.length} rows (${rows.length} unique gigs + ${extra.length} duplicate/bad rows).`);
console.log('Page states:', byState);
