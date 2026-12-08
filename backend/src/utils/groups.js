/**
 * Reads group chat messages from a WhatsApp session, and gives live and
 * historical messages the same public shape.
 */
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 500;
const LOAD_TIME_BUDGET_MS = 45000;

// System notices and placeholders rather than something a member sent.
const HIDDEN_TYPES = ['e2e_notification', 'notification', 'notification_template', 'gp2', 'protocol', 'revoked', 'ciphertext', 'call_log'];

/** Accepts a bare group ID or a full JID; returns the JID, or null if malformed. */
const normalizeGroupId = (value) => {
  const match = /^(\d+(?:-\d+)?)(@g\.us)?$/.exec(String(value || '').trim());
  return match && match[0].length <= 100 ? `${match[1]}@g.us` : null;
};

const widString = (wid) => (typeof wid === 'string' ? wid : wid?._serialized || wid?.$1 || null);

const isGroupContent = (data) => Boolean(data) && !data.isNotification && !HIDDEN_TYPES.includes(data.type);

/** Turns a serialized WhatsApp message into the public shape. */
const formatGroupMessage = (data) => {
  // For media messages, body holds an inline thumbnail rather than text.
  const isMedia = Boolean(data.mimetype);
  let text = (isMedia ? data.caption : data.body) || '';
  if (data.type === 'poll_creation') text = data.pollName || '';
  const senderId = widString(data.author) || widString(data.id?.participant) ||
    (data.id?.fromMe ? widString(data.from) : null);

  return {
    id: widString(data.id),
    timestamp: data.t,
    type: data.type,
    fromMe: Boolean(data.id?.fromMe),
    sender: {
      id: senderId,
      // Members who hide their number appear as @lid, with no phone number.
      phone: senderId?.endsWith('@c.us') ? senderId.split('@')[0].split(':')[0] : null,
      name: data.notifyName || null
    },
    text,
    media: isMedia ? { mimetype: data.mimetype, filename: data.filename || null } : null,
    poll: data.type === 'poll_creation'
      ? { question: data.pollName || '', options: (data.pollOptions || []).map((o) => o.name) }
      : null,
    edited: Boolean(data.latestEditMsgKey)
  };
};

/**
 * Reads one page of a group's messages, newest first, loading older history as
 * needed. `before` is { timestamp, id } of the oldest message already seen.
 * Returns null if the group isn't in the session's chat list.
 *
 * Runs inside the browser page, so it must stay self-contained.
 */
const readGroupMessages = async ({ groupId, limit, before, hiddenTypes, timeBudgetMs }) => {
  const chat = window.require('WAWebCollections').Chat.get(groupId);
  if (!chat) return null;

  const loader = window.require('WAWebChatLoadMessages');
  const idOf = (m) => m.id?._serialized || m.id?.$1 || '';
  const isOlder = (m) => before === null || m.t < before.timestamp || (m.t === before.timestamp && idOf(m) < before.id);
  const matching = () => chat.msgs.getModelsArray().filter((m) =>
    !m.isNotification && !hiddenTypes.includes(m.type) && isOlder(m));

  // One message beyond the limit tells us whether another page exists.
  const deadline = Date.now() + timeBudgetMs;
  let reachedStart = false;
  while (matching().length <= limit && !reachedStart && Date.now() < deadline) {
    const loaded = await loader.loadEarlierMsgs({ chat });
    reachedStart = !loaded || !loaded.length;
  }

  const found = matching().sort((a, b) => b.t - a.t || (idOf(a) < idOf(b) ? 1 : -1));
  const selected = found.slice(0, limit);

  return {
    group: { id: groupId, name: chat.name || chat.formattedTitle || 'Unknown' },
    messages: selected.map((m) => {
      const data = m.serialize();
      return {
        id: { _serialized: idOf(m), fromMe: Boolean(m.id?.fromMe), participant: m.id?.participant?._serialized || null },
        t: m.t,
        type: data.type,
        from: data.from?._serialized || data.from || null,
        author: data.author?._serialized || data.author || null,
        notifyName: data.notifyName || m.senderObj?.pushname || null,
        body: data.mimetype ? null : data.body,
        caption: data.caption,
        mimetype: data.mimetype,
        filename: data.filename,
        pollName: data.pollName,
        pollOptions: data.pollOptions ? data.pollOptions.map((o) => ({ name: o.name })) : null,
        latestEditMsgKey: Boolean(data.latestEditMsgKey)
      };
    }),
    hasMore: found.length > limit || !reachedStart
  };
};

const encodeCursor = (message) => `${message.timestamp}:${message.id}`;

const fetchGroupMessages = async (page, groupId, { limit = DEFAULT_PAGE_SIZE, before = null } = {}) => {
  const result = await page.evaluate(readGroupMessages, {
    groupId, limit, before, hiddenTypes: HIDDEN_TYPES, timeBudgetMs: LOAD_TIME_BUDGET_MS
  });
  if (!result) throw new Error('Group not found in this account\'s chats');
  const messages = result.messages.map(formatGroupMessage);
  const oldest = messages[messages.length - 1];
  // If time ran out before finding anything, the caller retries the same cursor.
  const nextBefore = result.hasMore
    ? (oldest ? encodeCursor(oldest) : before && `${before.timestamp}:${before.id}`)
    : null;
  return { group: result.group, messages, hasMore: result.hasMore, nextBefore };
};

/** Validates the limit/before query parameters of the group messages endpoint. */
const parseGroupPageQuery = ({ limit, before } = {}) => {
  const parsed = { limit: DEFAULT_PAGE_SIZE, before: null };
  if (limit !== undefined) {
    parsed.limit = /^[1-9]\d*$/.test(String(limit)) ? Number(limit) : null;
    if (!parsed.limit || parsed.limit > MAX_PAGE_SIZE) return { error: `limit must be between 1 and ${MAX_PAGE_SIZE}` };
  }
  if (before !== undefined) {
    const match = typeof before === 'string' && /^([1-9]\d{0,11}):([\w.@:-]{1,200})$/.exec(before);
    if (!match) return { error: 'before must be the nextBefore value from the previous page' };
    parsed.before = { timestamp: Number(match[1]), id: match[2] };
  }
  return parsed;
};

module.exports = {
  normalizeGroupId,
  isGroupContent,
  formatGroupMessage,
  readGroupMessages,
  fetchGroupMessages,
  parseGroupPageQuery
};
