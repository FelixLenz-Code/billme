import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp, getClientIdentifier, parseBooleanFlag } from './app';
import { createMemoryOfferStore, createMemoryPdfStore } from './storage/memory';

const fakeContext = (headers: Record<string, string>, remoteAddress?: string) => ({
  req: { header: (name: string) => headers[name.toLowerCase()] },
  env: remoteAddress ? { incoming: { socket: { remoteAddress } } } : undefined,
});

test('parseBooleanFlag understands false-like values (z.coerce.boolean would not)', () => {
  assert.equal(parseBooleanFlag(undefined, true), true);
  assert.equal(parseBooleanFlag('false', true), false);
  assert.equal(parseBooleanFlag('0', true), false);
  assert.equal(parseBooleanFlag('off', true), false);
  assert.equal(parseBooleanFlag('true', false), true);
  assert.equal(parseBooleanFlag('kaputt', true), true);
});

test('rate limit client id cannot be chosen by the client', () => {
  const spoofed = { 'x-forwarded-for': '6.6.6.6, 203.0.113.7', 'cf-connecting-ip': '7.7.7.7' };
  // Default: socket address, headers ignored.
  assert.equal(getClientIdentifier(fakeContext(spoofed, '198.51.100.1')), '198.51.100.1');
  // Behind a proxy the LAST X-Forwarded-For entry (added by the proxy) counts.
  assert.equal(getClientIdentifier(fakeContext(spoofed), 'x-forwarded-for'), '203.0.113.7');
  assert.equal(getClientIdentifier(fakeContext(spoofed), 'cf-connecting-ip'), '7.7.7.7');
  assert.equal(getClientIdentifier(fakeContext({}), 'x-forwarded-for'), 'unknown');
});

test('rotating X-Forwarded-For does not bypass the rate limit', async () => {
  const app = createApp({
    store: createMemoryOfferStore(),
    pdf: createMemoryPdfStore(),
    config: { publishApiKey: 'k', requirePublishApiKey: true, clientIpSource: 'x-forwarded-for' },
  });
  let limited = false;
  for (let i = 0; i < 200 && !limited; i += 1) {
    const res = await app.request('/d/does-not-exist-12345', {
      headers: { 'x-forwarded-for': `10.0.${i}.1, 203.0.113.99` },
    });
    limited = res.status === 429;
  }
  assert.equal(limited, true);
});

test('oversized PDF uploads are rejected', async () => {
  const app = createApp({
    store: createMemoryOfferStore(),
    pdf: createMemoryPdfStore(),
    config: { publishApiKey: 'k', requirePublishApiKey: true, maxPdfBytes: 1024 },
  });
  const form = new FormData();
  form.set('token', 'tok-0123456789abcdef');
  form.set('snapshot', JSON.stringify({ number: 'A-1' }));
  form.set('pdf', new Blob([new Uint8Array(2048)], { type: 'application/pdf' }), 'a.pdf');
  const res = await app.request('/offers', { method: 'POST', headers: { 'x-api-key': 'k' }, body: form });
  assert.equal(res.status, 413);
});
