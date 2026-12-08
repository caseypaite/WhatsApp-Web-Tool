// Offline tests for group message reads and formatting.
const assert = require('assert');
const { fetchGroupMessages, parseGroupPageQuery, normalizeGroupId, isGroupContent } = require('../src/utils/groups');

// Mimics WhatsApp Web: only the newest messages are in memory, older ones load in batches.
const fakePage = (loaded, older) => {
  const message = ([name, t]) => ({
    id: { _serialized: name }, t, type: 'chat',
    serialize: () => ({ type: 'chat', body: `text ${name}`, author: { _serialized: '911234@c.us' }, notifyName: 'Asha' })
  });
  const msgs = loaded.map(message);
  const chat = { name: 'Team', msgs: { getModelsArray: () => [...msgs] } };
  const modules = {
    WAWebCollections: { Chat: { get: (id) => (id === '1@g.us' ? chat : undefined) } },
    WAWebChatLoadMessages: {
      loadEarlierMsgs: async () => {
        const batch = (older.shift() || []).map(message);
        msgs.unshift(...batch);
        return batch.length ? batch : null;
      }
    }
  };
  return {
    evaluate: (fn, args) => {
      global.window = { require: (name) => modules[name] };
      return fn(args);
    }
  };
};

const tests = {
  'pages through history without skipping messages sharing a second': async () => {
    const page = fakePage([['d', 30], ['e', 40]], [[['a', 10], ['b', 20], ['c', 30]]]);
    const seen = [];
    let before;
    do {
      const result = await fetchGroupMessages(page, '1@g.us', parseGroupPageQuery({ limit: '2', before }));
      seen.push(...result.messages.map((m) => m.id));
      before = result.nextBefore ?? undefined;
    } while (before);
    assert.deepStrictEqual(seen, ['e', 'd', 'c', 'b', 'a']);
  },
  'reports the sender': async () => {
    const result = await fetchGroupMessages(fakePage([['a', 10]], []), '1@g.us');
    assert.deepStrictEqual(result.messages[0].sender, { id: '911234@c.us', phone: '911234', name: 'Asha' });
    assert.strictEqual(result.messages[0].text, 'text a');
  },
  'rejects unknown groups and bad input': async () => {
    await assert.rejects(fetchGroupMessages(fakePage([], []), '2@g.us'), /Group not found/);
    assert.strictEqual(normalizeGroupId('91-12'), '91-12@g.us');
    assert.strictEqual(normalizeGroupId('1@c.us'), null);
    assert.ok(parseGroupPageQuery({ before: 'x' }).error);
    assert.ok(parseGroupPageQuery({ limit: '501' }).error);
    assert.strictEqual(isGroupContent({ type: 'gp2' }), false);
  }
};

(async () => {
  for (const [name, test] of Object.entries(tests)) {
    await test();
    console.log(`✓ ${name}`);
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
