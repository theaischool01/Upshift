// FRD T15 / s.23 Security: no real secrets in the repository or in the built web bundles.
//   node scripts/verify-no-secrets.mjs        (npm run verify:secrets)
// Looks for common API-key shapes (Groq gsk_..., Google AIza..., generic sk-...) and for any .env file that could be committed.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const SKIP = new Set(['node_modules', '.git', 'package-lock.json']);
const PATTERNS = [
  ['Groq API key', /\bgsk_[A-Za-z0-9]{20,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{30,}\b/],
  ['Anthropic/OpenAI-style key', /\bsk-[A-Za-z0-9_-]{20,}\b/],
  ['Private key block', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
];
const TEXT = /\.(ts|tsx|js|mjs|cjs|json|md|sql|html|css|yml|yaml|txt|example)$/i;
const problems = [];

// A local .env is normal. It is a problem only if git would commit it.
function ignoredByGit(rel) {
  try { execFileSync('git', ['check-ignore', '-q', rel], { cwd: root, stdio: 'ignore' }); return true; } catch (e) {
    if (e.status === 1) return false; // git ran: not ignored
  }
  // git unavailable or not a repository: fall back to reading .gitignore
  try { return fs.readFileSync(path.join(root, '.gitignore'), 'utf8').split(/\r?\n/).some((l) => /^\/?(\*\*\/)?\.env(\*|\.\*)?$/.test(l.trim())); } catch { return false; }
}

function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) { walk(full); continue; }
    const rel = path.relative(root, full);
    if (name === '.env' || (name.startsWith('.env.') && name !== '.env.example')) { if (!ignoredByGit(rel)) problems.push(`${rel}: environment file is NOT git-ignored, so it could be committed`); continue; }
    if (!TEXT.test(name) || st.size > 2_000_000) continue;
    const text = fs.readFileSync(full, 'utf8');
    for (const [label, re] of PATTERNS) if (re.test(text)) problems.push(`${rel}: looks like a ${label}`);
    if (name === '.env.example') {
      for (const m of text.matchAll(/^([A-Z0-9_]*_(?:KEY|SECRET|PASSWORD|TOKEN))=(\S+)/gm)) {
        const v = m[2].replace(/#.*/, '').trim();
        if (v && !/^(change-me|changeme|your-|<|example|test|placeholder)/i.test(v)) problems.push(`.env.example: ${m[1]} has a non-placeholder value`);
      }
    }
    if (/VITE_[A-Z_]*(?:GROQ|GEMINI|SECRET|SERVICE)[A-Z_]*/.test(text) && !rel.startsWith('scripts')) problems.push(`${rel}: a server secret appears to be exposed to the browser through a VITE_ variable`);
  }
}
walk(root);
if (problems.length) { console.error('Secret check FAILED:\n - ' + problems.join('\n - ')); process.exit(1); }
console.log('Secret check passed: no keys, no .env files, nothing exposed to the browser.');
