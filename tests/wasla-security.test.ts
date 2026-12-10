import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendUtmParameters,
  computeAuditIntegrityHash,
  computeVisitorHash,
  extractPrivacyIpPrefix,
  generateApiKey,
  generateShortCode,
  hashPassword,
  isPrivateOrReservedIp,
  parseUserAgent,
  sanitizeAlias,
  signSessionToken,
  validateBioActionUrl,
  validateDestinationUrl,
  verifyPassword,
  verifySessionToken,
} from '../src/lib/security.ts';
import { roleHasPermission } from '../src/middleware/auth.ts';

test('Password hashing uses salted scrypt and verifies securely', () => {
  const hash = hashPassword('Sudan#2026Strong');
  assert.ok(hash.startsWith('scrypt$'));
  assert.equal(verifyPassword('Sudan#2026Strong', hash), true);
  assert.equal(verifyPassword('WrongPass', hash), false);
});

test('Session tokens verify validly and reject tampering or expiry', () => {
  const token = signSessionToken({ userId: 42, sessionKey: 'sess-1', exp: Date.now() + 60_000 });
  const parsed = verifySessionToken(token);
  assert.equal(parsed?.userId, 42);
  assert.equal(parsed?.sessionKey, 'sess-1');

  const tampered = `${token.slice(0, -3)}xxx`;
  assert.equal(verifySessionToken(tampered), null);

  const expired = signSessionToken({ userId: 42, sessionKey: 'sess-1', exp: Date.now() - 1000 });
  assert.equal(verifySessionToken(expired), null);
});

test('SSRF and unsafe URL schemes are rejected while valid HTTPS URLs pass', () => {
  assert.equal(validateDestinationUrl('https://wasla.sd/offers?id=1').valid, true);
  assert.equal(validateDestinationUrl('http://localhost:3000/admin').valid, false);
  assert.equal(validateDestinationUrl('http://127.0.0.1/secret').valid, false);
  assert.equal(validateDestinationUrl('http://169.254.169.254/latest/meta-data/').valid, false);
  assert.equal(validateDestinationUrl('http://192.168.1.10/router').valid, false);
  assert.equal(validateDestinationUrl('http://10.0.0.5/internal').valid, false);
  assert.equal(validateDestinationUrl('javascript:alert(1)').valid, false);
  assert.equal(validateDestinationUrl('data:text/html,<script>alert(1)</script>').valid, false);
  assert.equal(validateDestinationUrl('https://user:pass@example.com').valid, false);
});

test('Private and loopback IPs are flagged', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('172.16.5.4'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
});

test('Bio action URLs allow tel: and mailto: while blocking javascript:', () => {
  assert.equal(validateBioActionUrl('tel:+249912345678').valid, true);
  assert.equal(validateBioActionUrl('mailto:info@wasla.sd').valid, true);
  assert.equal(validateBioActionUrl('javascript:void(0)').valid, false);
});

test('Short code & alias sanitizer enforce constraints and block reserved paths', () => {
  const code = generateShortCode(8);
  assert.equal(code.length, 8);
  assert.equal(sanitizeAlias('ramadan-2026').valid, true);
  assert.equal(sanitizeAlias('admin').valid, false);
  assert.equal(sanitizeAlias('api').valid, false);
  assert.equal(sanitizeAlias('a').valid, false);
});

test('UTM builder appends missing UTM tags without breaking existing query params', () => {
  const url = appendUtmParameters('https://shop.sd/item?ref=home', {
    source: 'facebook',
    campaign: 'eid',
  });
  assert.ok(url.includes('ref=home'));
  assert.ok(url.includes('utm_source=facebook'));
  assert.ok(url.includes('utm_campaign=eid'));
});

test('Role RBAC matrix enforces workspace isolation permissions', () => {
  assert.equal(roleHasPermission('owner', 'billing:manage'), true);
  assert.equal(roleHasPermission('admin', 'billing:manage'), false);
  assert.equal(roleHasPermission('editor', 'links:write'), true);
  assert.equal(roleHasPermission('viewer', 'links:write'), false);
  assert.equal(roleHasPermission('analyst', 'analytics:export'), true);
  assert.equal(roleHasPermission('viewer', 'analytics:export'), false);
});

test('Privacy helpers anonymize IPs and detect bots accurately', () => {
  assert.equal(extractPrivacyIpPrefix('196.202.135.42'), '196.202.135.0/24');
  const h1 = computeVisitorHash('196.202.135.42', 'Mozilla/5.0', '2026-12-10');
  const h2 = computeVisitorHash('196.202.135.42', 'Mozilla/5.0', '2026-12-11');
  assert.notEqual(h1, h2);

  assert.equal(parseUserAgent('Mozilla/5.0 (Linux; Android 13; Mobile) Chrome/120').deviceCategory, 'Mobile');
  assert.equal(parseUserAgent('Googlebot/2.1 (+http://www.google.com/bot.html)').isBot, true);
});

test('API keys and audit integrity hashes are generated properly', () => {
  const k = generateApiKey();
  assert.ok(k.rawKey.startsWith('ws_live_'));
  assert.equal(k.hash.length, 64);

  const hash = computeAuditIntegrityHash({
    actorEmail: 'admin@wasla.sd',
    action: 'admin.plan.update',
    targetType: 'subscription_plan',
    targetId: '2',
    timestampIso: '2026-12-10T10:00:00.000Z',
  });
  assert.equal(hash.length, 64);
});
