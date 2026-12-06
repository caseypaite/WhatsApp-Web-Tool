/**
 * Reads the channels (newsletters) a WhatsApp session follows, straight from
 * WhatsApp Web's collections.
 *
 * Runs inside the browser page via pupPage.evaluate(), so it must stay
 * self-contained: no references to anything in the Node.js scope.
 */
const readSubscribedChannels = async () => {
  const collections = window.require('WAWebCollections');
  const store = collections.WAWebNewsletterCollection || collections.NewsletterCollection;
  if (!store || typeof store.getModelsArray !== 'function') {
    throw new Error('WhatsApp channel store is unavailable');
  }
  const metadataStore = collections.NewsletterMetadataCollection || collections.WAWebNewsletterMetadataCollection;

  const channels = await Promise.all(store.getModelsArray().map(async (channel) => {
    const id = channel.id?._serialized;
    if (!id) return null;

    const metadata = channel.newsletterMetadata;
    // membershipType is only reliable after a refresh. A failed refresh must not
    // drop the channel, since its ID is already known.
    try {
      if (metadata) await metadataStore?.update(channel.id);
    } catch (e) {}

    let data = {};
    try {
      data = metadata?.serialize() || {};
    } catch (e) {}

    const inviteCode = metadata?.inviteCode || data.inviteCode;

    return {
      id,
      name: channel.name || channel.formattedTitle || data.name || 'Unknown',
      role: metadata?.membershipType || data.membershipType || null,
      description: metadata?.description || data.description || '',
      inviteLink: inviteCode ? `https://whatsapp.com/channel/${inviteCode}` : null,
      subscribersCount: metadata?.size ?? data.size ?? data.subscribersCount ?? null,
      verified: metadata?.verified ?? data.verified ?? null
    };
  }));

  // 'guest' marks a channel that was only previewed, not followed.
  return channels.filter((channel) => channel && channel.role !== 'guest');
};

const listSubscribedChannels = (page) => page.evaluate(readSubscribedChannels);

/**
 * Reads one page of a subscribed channel's posts, loading older history from
 * WhatsApp as needed. Returns null if the channel isn't in the session's
 * channel list.
 *
 * By default pages run newest first, optionally older than `before`. With
 * `after`, returns the posts newer than that serverId, oldest first.
 *
 * Runs inside the browser page, so it must stay self-contained too.
 */
const readChannelMessages = async ({ channelId, limit, before, after = null, timeBudgetMs }) => {
  const collections = window.require('WAWebCollections');
  const store = collections.WAWebNewsletterCollection || collections.NewsletterCollection;
  const channel = store?.get(channelId);
  if (!channel) return null;

  const loader = window.require('WAWebChatLoadMessages');
  const hidden = new Set(['newsletter_notification', 'revoked']);
  // Our own posts have no serverId until WhatsApp's server acknowledges them.
  const matchingPosts = () => channel.msgs.getModelsArray().filter((m) =>
    !m.isNotification && !hidden.has(m.type) && Number.isInteger(m.serverId) &&
    (after === null ? before === null || m.serverId < before : m.serverId > after));

  // Newest first: one post beyond the limit tells us whether another page exists.
  // With `after`: history must reach back to that post, or some would be skipped.
  const haveEnough = () => (after === null
    ? matchingPosts().length > limit
    : channel.msgs.getModelsArray().some((m) =>
      !m.isNotification && m.type !== 'newsletter_notification' && m.serverId <= after));

  const deadline = Date.now() + timeBudgetMs;
  let reachedStart = false;
  while (!haveEnough() && !reachedStart && Date.now() < deadline) {
    const loaded = await loader.loadEarlierMsgs({ chat: channel });
    reachedStart = !loaded || !loaded.length;
  }

  const complete = after === null || reachedStart || haveEnough();
  const posts = complete ? matchingPosts() : [];
  posts.sort((a, b) => (after === null ? b.serverId - a.serverId : a.serverId - b.serverId));
  const selected = posts.slice(0, limit);
  const hasMore = posts.length > limit || (after === null ? !reachedStart : !complete);

  const metadata = channel.newsletterMetadata;
  const info = {
    id: channelId,
    name: channel.name || channel.formattedTitle || metadata?.name || 'Unknown',
    role: metadata?.membershipType || null,
    inviteLink: metadata?.inviteCode ? `https://whatsapp.com/channel/${metadata.inviteCode}` : null
  };

  const messages = selected.map((m) => {
    const data = m.serialize();
    // For media posts, body holds an inline thumbnail rather than text.
    const isMedia = Boolean(data.mimetype);
    let text = (isMedia ? data.caption : data.body) || '';
    if (data.type === 'poll_creation') text = data.pollName || '';

    return {
      id: m.id?._serialized || m.id?.$1 || null,
      serverId: m.serverId,
      timestamp: m.t,
      type: data.type,
      fromMe: Boolean(m.id?.fromMe),
      text,
      media: isMedia ? { mimetype: data.mimetype, filename: data.filename || null } : null,
      poll: data.type === 'poll_creation'
        ? { question: data.pollName || '', options: (data.pollOptions || []).map((o) => o.name) }
        : null,
      edited: Boolean(data.latestEditMsgKey),
      viewCount: data.viewCount ?? null,
      forwardsCount: data.forwardsCount ?? null
    };
  });

  // If the time budget ran out before finding anything, the caller retries from
  // the same cursor and picks up the history loaded so far.
  const nextBefore = after === null && hasMore ? (messages[messages.length - 1]?.serverId ?? before) : null;

  return { channel: info, messages, hasMore, nextBefore };
};

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 500;
const LOAD_TIME_BUDGET_MS = 45000;

const fetchChannelMessages = async (page, channelId, { limit = DEFAULT_PAGE_SIZE, before = null, after = null } = {}) => {
  const result = await page.evaluate(readChannelMessages, { channelId, limit, before, after, timeBudgetMs: LOAD_TIME_BUDGET_MS });
  if (!result) throw new Error('Channel not found in this account\'s subscriptions');
  return result;
};

/** Accepts a bare channel ID or a full JID; returns the JID, or null if malformed. */
const normalizeChannelId = (value) => {
  const match = /^(\d+)(@newsletter)?$/.exec(String(value || '').trim());
  return match ? `${match[1]}@newsletter` : null;
};

/** Validates the limit/before query parameters of the channel messages endpoint. */
const parsePageQuery = ({ limit, before } = {}) => {
  const toPositiveInt = (value) => (/^[1-9]\d*$/.test(String(value)) ? Number(value) : null);
  const parsed = { limit: DEFAULT_PAGE_SIZE, before: null };

  if (limit !== undefined) {
    parsed.limit = toPositiveInt(limit);
    if (!parsed.limit || parsed.limit > MAX_PAGE_SIZE) return { error: `limit must be between 1 and ${MAX_PAGE_SIZE}` };
  }
  if (before !== undefined) {
    parsed.before = toPositiveInt(before);
    if (!parsed.before) return { error: 'before must be a positive integer (use nextBefore from the previous page)' };
  }
  return parsed;
};

module.exports = {
  listSubscribedChannels,
  fetchChannelMessages,
  normalizeChannelId,
  parsePageQuery,
  readSubscribedChannels,
  readChannelMessages
};
