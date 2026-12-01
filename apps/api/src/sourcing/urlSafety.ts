import dns from 'node:dns/promises';
import net from 'node:net';

// AI providers return links that came from the open web. A hostile page could make a model return a link to
// something internal (localhost, a private network, a cloud metadata address). Before the server ever fetches
// such a link, it must point at the public internet. (FRD s.24: safe source access.)

function v4Private(ip: string): boolean {
  const [a, b, c] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 0 && c === 0) || (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || a >= 224;
}
export function isPrivateIp(ip: string): boolean {
  const v = net.isIP(ip);
  if (v === 4) return v4Private(ip);
  if (v === 6) {
    const s = ip.toLowerCase();
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return v4Private(mapped[1]);
    return s === '::' || s === '::1' || s.startsWith('fc') || s.startsWith('fd') || /^fe[89ab]/.test(s);
  }
  return true; // not an IP at all: treat as unsafe
}

export const allowPrivateHosts = () => process.env.SOURCING_ALLOW_PRIVATE_HOSTS === 'true' && process.env.NODE_ENV !== 'production';

export async function assertPublicUrl(raw: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  let u: URL;
  try { u = new URL(raw); } catch { return { ok: false, reason: 'not a valid URL' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: 'only http(s) links are allowed' };
  if (allowPrivateHosts()) return { ok: true }; // development demo only (never in production)
  if (u.username || u.password) return { ok: false, reason: 'links with embedded credentials are not allowed' };
  if (u.port && u.port !== '80' && u.port !== '443') return { ok: false, reason: `port ${u.port} is not allowed` };
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return { ok: false, reason: 'internal host name' };
  if (net.isIP(host)) return isPrivateIp(host) ? { ok: false, reason: 'private or reserved IP address' } : { ok: true };
  try {
    const addrs = await dns.lookup(host, { all: true });
    if (addrs.length === 0) return { ok: false, reason: 'host does not resolve' };
    if (addrs.some((a) => isPrivateIp(a.address))) return { ok: false, reason: 'host resolves to a private or reserved address' };
    return { ok: true };
  } catch { return { ok: false, reason: 'host does not resolve' }; }
}
