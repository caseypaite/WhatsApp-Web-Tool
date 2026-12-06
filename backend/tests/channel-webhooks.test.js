// Offline tests for channel webhook delivery and cursor-based channel reads.
const assert = require('assert');
const http = require('http');
const { postWebhook, sign } = require('../src/utils/webhook-delivery');
const { createUrlGuard } = require('../src/utils/safe-fetch');
const { readChannelMessages } = require('../src/utils/channels');

const loopbackGuard = createUrlGuard({ isAllowed: () => true });

const withReceiver = async (status, run) => {
  const received = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      received.push({ headers: req.headers, body });
      res.writeHead(status, status === 302 ? { Location: '/elsewhere' } : {});
      res.end();
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}/hook`, received);
  } finally {
    server.close();
  }
};

const request = (url) => ({
  url, secret: 's3cret', authorization: 'Bearer abc',
  payload: { event: 'channel.message', deliveryId: '1:x', message: { text: 'héllo' } }
});

// Mimics WhatsApp Web: only the newest posts are in memory, older ones load in batches.
const fakeWindow = (loadedIds, olderBatches) => {
  const post = (serverId) => ({ serverId, t: serverId, type: 'chat', id: { _serialized: `m${serverId}` }, serialize: () => ({ type: 'chat', body: `post ${serverId}` }) });
  const msgs = loadedIds.map(post);
  const channel = { name: 'News', msgs: { getModelsArray: () => [...msgs] } };
  const modules = {
    WAWebCollections: { WAWebNewsletterCollection: { get: () => channel } },
    WAWebChatLoadMessages: {
      loadEarlierMsgs: async () => {
        const batch = (olderBatches.shift() || []).map(post);
        msgs.unshift(...batch);
        return batch.length ? batch : null;
      }
    }
  };
  return { require: (name) => modules[name] };
};

const readAfter = (after, limit, loaded, older, timeBudgetMs = 1000) => {
  global.window = fakeWindow(loaded, older);
  return readChannelMessages({ channelId: '1@newsletter', limit, before: null, after, timeBudgetMs });
};
const ids = (result) => result.messages.map((m) => m.serverId);

const tests = {
  'delivers a signed JSON payload': () => withReceiver(204, async (url, received) => {
    assert.strictEqual(await postWebhook(request(url), { guard: loopbackGuard }), 204);
    const [{ headers, body }] = received;
    assert.strictEqual(headers['x-wawat-signature'], sign('s3cret', headers['x-wawat-timestamp'], body));
    assert.strictEqual(headers.authorization, 'Bearer abc');
    assert.strictEqual(JSON.parse(body).message.text, 'héllo');
  }),
  'treats errors and redirects as failures': async () => {
    for (const status of [302, 500]) {
      await withReceiver(status, async (url, received) => {
        await assert.rejects(postWebhook(request(url), { guard: loopbackGuard }), new RegExp(`HTTP ${status}`));
        assert.strictEqual(received.length, 1);
      });
    }
  },
  'blocks private addresses by default': () => withReceiver(200, async (url, received) => {
    await assert.rejects(async () => postWebhook(request(url)), /SSRF/);
    assert.strictEqual(received.length, 0);
  }),
  'reads posts after a cursor, oldest first, loading the gap': async () => {
    const result = await readAfter(3, 2, [7, 8], [[5, 6], [3, 4], [1, 2]]);
    assert.deepStrictEqual(ids(result), [4, 5]);
    assert.strictEqual(result.hasMore, true);
  },
  'returns nothing when the cursor is current': async () => {
    const result = await readAfter(8, 5, [7, 8], []);
    assert.deepStrictEqual(ids(result), []);
    assert.strictEqual(result.hasMore, false);
  },
  'never skips posts when history is not loaded back to the cursor': async () => {
    const result = await readAfter(3, 5, [7, 8], [[5, 6]], 0);
    assert.deepStrictEqual(ids(result), []);
    assert.strictEqual(result.hasMore, true);
  },
  'ignores posts the server has not acknowledged yet': async () => {
    const result = await readAfter(null, 1, [7, 8, undefined], [[5, 6]]);
    assert.deepStrictEqual(ids(result), [8]);
  },
  'still pages newest first without a cursor': async () => {
    const result = await readAfter(null, 2, [7, 8], [[5, 6]]);
    assert.deepStrictEqual(ids(result), [8, 7]);
    assert.strictEqual(result.nextBefore, 7);
  }
};

(async () => {
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test();
      console.log(`✅ Channel webhooks ${name}: PASSED`);
    } catch (e) {
      console.error(`❌ Channel webhooks ${name}: FAILED`, e.message);
      process.exitCode = 1;
    }
  }
})();
