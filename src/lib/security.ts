import crypto from 'node:crypto';
import net from 'node:net';

// Ephemeral fallback for local preview if SESSION_SECRET is unset
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
const getSigningSecret = (): string => process.env['SESSION_SECRET'] || EPHEMERAL_SECRET;

// Password hashing via Node scrypt (OWASP-compliant salt + timing-safe comparison)
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(hexKey, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateShortCode(length = 7): string {
  const alphabet = '23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return out;
}

export function generateApiKey(): { rawKey: string; prefix: string; hash: string } {
  const random = crypto.randomBytes(24).toString('base64url');
  const rawKey = `ws_live_${random}`;
  const prefix = rawKey.slice(0, 15);
  return { rawKey, prefix, hash: sha256Hex(rawKey) };
}

export interface SessionTokenPayload {
  userId: number;
  sessionKey: string;
  exp: number;
}

export function signSessionToken(payload: SessionTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `wasla.${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  if (!token.startsWith('wasla.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed.userId || !parsed.sessionKey || !parsed.exp) return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

// SSRF & Open Redirect & Phishing Guard
const PRIVATE_HOST_NAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
  '0.0.0.0',
  '::1',
]);

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (clean === '::1' || clean === '::' || clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
    return true;
  }
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(clean.slice(7));
  }
  if (!net.isIPv4(clean)) return false;
  const octets = clean.split('.').map(Number);
  if (octets.length !== 4 || octets.some((o) => Number.isNaN(o))) return true;
  const [a, b] = octets as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return false;
}

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  hostname?: string;
  error?: string;
}

export function validateDestinationUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { valid: false, error: 'URL must be between 1 and 2048 characters.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Invalid URL format. Include https:// or http://.' };
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== 'http:' && protocol !== 'https:') {
    return { valid: false, error: 'Only http:// and https:// URLs are permitted.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Embedded URL credentials are not permitted.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || PRIVATE_HOST_NAMES.has(hostname) || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    return { valid: false, error: 'Localhost, internal, and private network addresses are blocked.' };
  }

  if (net.isIP(hostname.replace(/^\[|\]$/g, '')) && isPrivateOrReservedIp(hostname)) {
    return { valid: false, error: 'Private or reserved IP destinations are blocked.' };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    hostname,
  };
}

export function validateBioActionUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { valid: false, error: 'URL is required and must be under 2048 characters.' };
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('tel:') || lower.startsWith('mailto:')) {
    return { valid: true, normalizedUrl: trimmed };
  }
  return validateDestinationUrl(trimmed);
}

export function sanitizeAlias(alias: string): { valid: boolean; cleaned: string; error?: string } {
  const cleaned = alias.trim();
  if (!/^[a-zA-Z0-9_-]{3,40}$/.test(cleaned)) {
    return {
      valid: false,
      cleaned,
      error: 'Alias must be 3–40 characters using letters, numbers, hyphens, or underscores.',
    };
  }
  const reserved = new Set(['api', 'r', 'u', 'admin', 'login', 'register', 'dashboard', 'qr', 'auth', 'health']);
  if (reserved.has(cleaned.toLowerCase())) {
    return { valid: false, cleaned, error: 'This alias is reserved by the platform.' };
  }
  return { valid: true, cleaned };
}

export function appendUtmParameters(
  destinationUrl: string,
  utm: { source?: string; medium?: string; campaign?: string; term?: string; content?: string },
): string {
  try {
    const url = new URL(destinationUrl);
    if (utm.source && !url.searchParams.has('utm_source')) url.searchParams.set('utm_source', utm.source);
    if (utm.medium && !url.searchParams.has('utm_medium')) url.searchParams.set('utm_medium', utm.medium);
    if (utm.campaign && !url.searchParams.has('utm_campaign')) url.searchParams.set('utm_campaign', utm.campaign);
    if (utm.term && !url.searchParams.has('utm_term')) url.searchParams.set('utm_term', utm.term);
    if (utm.content && !url.searchParams.has('utm_content')) url.searchParams.set('utm_content', utm.content);
    return url.toString();
  } catch {
    return destinationUrl;
  }
}

export function parseUserAgent(ua: string): {
  deviceCategory: 'Mobile' | 'Tablet' | 'Desktop' | 'Bot';
  os: string;
  browser: string;
  isBot: boolean;
} {
  const lower = ua.toLowerCase();
  const isBot =
    /bot|crawler|spider|slurp|curl|wget|python-requests|httpclient|headless|lighthouse|whatsapp|telegrambot|facebookexternalhit/.test(
      lower,
    );

  let deviceCategory: 'Mobile' | 'Tablet' | 'Desktop' | 'Bot' = 'Desktop';
  if (isBot) {
    deviceCategory = 'Bot';
  } else if (/ipad|tablet|playbook|silk/.test(lower)) {
    deviceCategory = 'Tablet';
  } else if (/mobi|android|iphone|ipod/.test(lower)) {
    deviceCategory = 'Mobile';
  }

  let os = 'Other';
  if (/android/.test(lower)) os = 'Android';
  else if (/iphone|ipad|ipod/.test(lower)) os = 'iOS';
  else if (/windows/.test(lower)) os = 'Windows';
  else if (/mac os x|macintosh/.test(lower)) os = 'macOS';
  else if (/linux/.test(lower)) os = 'Linux';

  let browser = 'Other';
  if (/edg\//.test(lower)) browser = 'Edge';
  else if (/opr\/|opera/.test(lower)) browser = 'Opera';
  else if (/chrome|crios/.test(lower)) browser = 'Chrome';
  else if (/firefox|fxios/.test(lower)) browser = 'Firefox';
  else if (/safari/.test(lower)) browser = 'Safari';

  return { deviceCategory, os, browser, isBot };
}

export function extractPrivacyIpPrefix(ip: string): string {
  if (!ip) return 'unknown';
  const clean = ip.replace('::ffff:', '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.');
    return `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
  }
  const parts = clean.split(':');
  return `${parts.slice(0, 3).join(':')}::/48`;
}

export function computeVisitorHash(ip: string, userAgent: string, saltDay: string): string {
  return sha256Hex(`${ip}|${userAgent}|${saltDay}`).slice(0, 24);
}

export function computeAuditIntegrityHash(input: {
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  timestampIso: string;
}): string {
  return sha256Hex(
    `${input.actorEmail}|${input.action}|${input.targetType}|${input.targetId}|${input.timestampIso}|${getSigningSecret()}`,
  );
}
