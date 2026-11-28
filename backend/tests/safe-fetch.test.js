// Offline tests for the SSRF guard. Downloads go through the real
// MessageMedia.fromUrl, against servers on loopback addresses.
const assert = require('assert');
const http = require('http');
const { MessageMedia } = require('whatsapp-web.js');
const { agent, isUrlSafe, isPublicAddress, createUrlGuard } = require('../src/utils/safe-fetch');

const BLOCKED = /Potential SSRF attempt blocked/;

const download = (url, guardAgent) =>
  MessageMedia.fromUrl(url, { unsafeMime: true, reqOptions: { agent: guardAgent } });

const listen = (host, handler) => new Promise((resolve) => {
  const server = http.createServer(handler).listen(0, host, () => resolve(server));
});

// A fake resolver: each hostname maps to a list of answers, one per lookup.
const fakeResolve = (table) => (hostname, options, callback) => {
  const answers = table[hostname];
  if (!answers) return callback(new Error(`ENOTFOUND ${hostname}`));
  const next = answers.length > 1 ? answers.shift() : answers[0];
  return callback(null, next.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })));
};

const tests = {
  'blocks non-public addresses': () => {
    [
      '0.0.0.0', '10.0.0.1', '100.64.0.1', '127.0.0.1', '127.255.255.254', '169.254.169.254',
      '172.16.0.1', '172.31.255.255', '192.168.1.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
      '::', '::1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'fe80::1%eth0', 'fec0::1', 'ff02::1',
      '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '::ffff:169.254.169.254',
      '::ffff:8.8.8.8', '::127.0.0.1', '64:ff9b::a00:1', '2002:7f00:1::', '2001::1',
      '2001:db8::1', 'not-an-ip', ''
    ].forEach((address) => assert.strictEqual(isPublicAddress(address), false, `${address} should be blocked`));
  },

  'allows public addresses': () => {
    [
      '1.1.1.1', '8.8.8.8', '100.63.255.255', '100.128.0.1', '172.15.255.255', '172.32.0.1',
      '172.64.80.1', '2606:4700::1111', '2001:4860:4860::8888', '2400:cb00::1'
    ].forEach((address) => assert.strictEqual(isPublicAddress(address), true, `${address} should be allowed`));
  },

  'pre-check rejects unsafe URLs, including disguised IP literals': async () => {
    for (const url of [
      'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://127.1/',
      'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[fd00::1]/', 'http://localhost/',
      'http://user@169.254.169.254/latest/meta-data/', 'file:///etc/passwd', 'ftp://8.8.8.8/', 'nonsense'
    ]) {
      assert.strictEqual(await isUrlSafe(url), false, `${url} should be rejected`);
    }
    assert.strictEqual(await isUrlSafe('https://8.8.8.8/a.png'), true);
    assert.strictEqual(await isUrlSafe('http://[2606:4700::1111]/a.png'), true);
  },

  'pre-check rejects a hostname if any DNS answer is private': async () => {
    const guard = createUrlGuard({
      resolve: fakeResolve({ 'mixed.test': [['8.8.8.8', 'fd00::1']], 'good.test': [['8.8.8.8']] })
    });
    assert.strictEqual(await guard.isUrlSafe('http://mixed.test/'), false);
    assert.strictEqual(await guard.isUrlSafe('http://good.test/'), true);
    assert.strictEqual(await guard.isUrlSafe('http://missing.test/'), false);
  },

  'download never reaches a loopback server': async () => {
    let hits = 0;
    const server = await listen('127.0.0.1', (req, res) => { hits += 1; res.end('secret'); });
    const { port } = server.address();
    try {
      for (const host of ['127.0.0.1', 'localhost', '[::ffff:127.0.0.1]']) {
        await assert.rejects(download(`http://${host}:${port}/x.txt`, agent), BLOCKED, host);
      }
      assert.strictEqual(hits, 0);
    } finally {
      server.close();
    }
  },

  // For the next tests 127.0.0.1 stands in for a "public" host and 127.0.0.2
  // for an internal one.
  'download blocks redirects to internal addresses': async () => {
    let internalHits = 0;
    const internal = await listen('127.0.0.2', (req, res) => { internalHits += 1; res.end('secret'); });
    const internalPort = internal.address().port;
    const front = await listen('127.0.0.1', (req, res) => {
      const target = new URL(req.url, 'http://x').searchParams.get('to');
      if (target) {
        res.writeHead(302, { location: target });
        return res.end();
      }
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end('public file');
    });
    const guard = createUrlGuard({
      isAllowed: (address) => address === '127.0.0.1',
      resolve: fakeResolve({ 'public.test': [['127.0.0.1']], 'internal.test': [['127.0.0.2']] })
    });
    const base = `http://public.test:${front.address().port}`;
    const via = (target) => `${base}/r?to=${encodeURIComponent(target)}`;
    try {
      // Control: ordinary downloads and allowed redirects still work.
      for (const url of [`${base}/ok.txt`, via(`${base}/ok.txt`)]) {
        const media = await download(url, guard.agent);
        assert.strictEqual(Buffer.from(media.data, 'base64').toString(), 'public file');
      }
      for (const target of [
        `http://127.0.0.2:${internalPort}/`,
        `http://internal.test:${internalPort}/`,
        via(`http://127.0.0.2:${internalPort}/`) // second hop
      ]) {
        await assert.rejects(download(via(target), guard.agent), BLOCKED, target);
      }
      assert.strictEqual(internalHits, 0);
    } finally {
      front.close();
      internal.close();
    }
  },

  'download blocks DNS rebinding after the pre-check': async () => {
    let internalHits = 0;
    const internal = await listen('127.0.0.2', (req, res) => { internalHits += 1; res.end('secret'); });
    // First lookup is "public", every later one is internal.
    const guard = createUrlGuard({
      isAllowed: (address) => address === '127.0.0.1',
      resolve: fakeResolve({ 'rebind.test': [['127.0.0.1'], ['127.0.0.2']] })
    });
    const url = `http://rebind.test:${internal.address().port}/x.txt`;
    try {
      assert.strictEqual(await guard.isUrlSafe(url), true);
      await assert.rejects(download(url, guard.agent), BLOCKED);
      assert.strictEqual(internalHits, 0);
    } finally {
      internal.close();
    }
  }
};

(async () => {
  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test();
      console.log(`✅ SSRF guard ${name}: PASSED`);
    } catch (err) {
      failed += 1;
      console.error(`❌ SSRF guard ${name}: FAILED`, err.message);
    }
  }
  process.exit(failed ? 1 : 0);
})();
