// Signed JSON POSTs to admin-configured webhook URLs.
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const safeFetch = require('./safe-fetch');

const TIMEOUT_MS = 10000;

const sign = (secret, timestamp, body) =>
  `sha256=${crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;

/**
 * Resolves on a 2xx response and rejects otherwise. Redirects are not followed.
 * `guard` supplies the SSRF-protected agent; it is injectable for tests.
 */
const postWebhook = ({ url, secret, authorization, payload }, { guard = safeFetch, timeoutMs = TIMEOUT_MS } = {}) =>
  new Promise((resolve, reject) => {
    const target = new URL(url);
    const body = JSON.stringify(payload);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const headers = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      'User-Agent': 'WAWAT-Webhook/1',
      'X-WAWAT-Event': payload.event,
      'X-WAWAT-Delivery': payload.deliveryId,
      'X-WAWAT-Timestamp': timestamp,
      'X-WAWAT-Signature': sign(secret, timestamp, body)
    };
    if (authorization) headers.Authorization = authorization;

    const transport = target.protocol === 'https:' ? https : http;
    const request = transport.request(target, {
      method: 'POST',
      headers,
      agent: guard.agent(target),
      signal: AbortSignal.timeout(timeoutMs)
    }, (response) => {
      response.on('error', () => {});
      // Only the status matters; don't read an arbitrarily large body.
      response.destroy();
      if (response.statusCode >= 200 && response.statusCode < 300) return resolve(response.statusCode);
      return reject(new Error(`Webhook responded with HTTP ${response.statusCode}`));
    });
    request.on('error', (err) => reject(err.name === 'AbortError' ? new Error('Webhook request timed out') : err));
    request.end(body);
  });

module.exports = { postWebhook, sign };
