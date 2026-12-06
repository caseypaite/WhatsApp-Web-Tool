/**
 * Forwards new posts of channels to remote HTTP endpoints, for the root
 * WhatsApp account or for a user-linked session.
 *
 * Each webhook keeps a cursor (the serverId of the last delivered post). A live
 * message event or a periodic sweep delivers everything newer than the cursor,
 * oldest first, and the cursor only moves after the receiver answers 2xx. Posts
 * are therefore retried until accepted, and delivery is at least once.
 */
const crypto = require('crypto');
const db = require('../config/db');
const whatsappService = require('./whatsapp.service');
const userWhatsappService = require('./user-whatsapp.service');
const safeFetch = require('../utils/safe-fetch');
const { postWebhook } = require('../utils/webhook-delivery');
const { normalizeChannelId } = require('../utils/channels');

const SWEEP_INTERVAL_MS = 60000;
const EVENT_DELAY_MS = 2000; // lets a fresh post settle before it is read
const BATCH_SIZE = 20;
const MAX_BATCHES_PER_RUN = 5;
const MAX_BACKOFF_SECONDS = 3600;

class ValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const backoffSeconds = (failures) => Math.min(30 * 2 ** (failures - 1), MAX_BACKOFF_SECONDS);

const newSecret = () => `whsec_${crypto.randomBytes(24).toString('hex')}`;

// Secrets are never echoed back, except a signing secret at the moment it is issued.
const present = (row) => ({
  id: row.id,
  channelId: row.channel_id,
  channelName: row.channel_name,
  sessionUserId: row.session_user_id,
  account: row.session_user_id ? 'user' : 'root',
  url: row.url,
  enabled: row.is_enabled,
  hasAuthorization: Boolean(row.authorization_header),
  lastServerId: Number(row.last_server_id),
  deliveredCount: row.delivered_count,
  consecutiveFailures: row.consecutive_failures,
  nextAttemptAt: row.next_attempt_at,
  lastDeliveredAt: row.last_delivered_at,
  lastError: row.last_error,
  createdAt: row.created_at
});

const createChannelWebhookService = ({
  database = db,
  whatsapp = whatsappService,
  userWhatsapp = userWhatsappService,
  deliver = postWebhook,
  isUrlSafe = safeFetch.isUrlSafe
} = {}) => {
  const running = new Set();
  const rerun = new Set();
  const pendingEvents = new Map();

  // Everything that depends on which WhatsApp session a webhook watches.
  const sessionFor = (userId) => (userId
    ? {
      read: (channelId, options) => userWhatsapp.getChannelMessages(userId, channelId, options),
      isReady: () => userWhatsapp.isSessionReady(userId),
      account: () => ({ id: userWhatsapp.getAccountId(userId), type: 'user', userId: Number(userId) })
    }
    : {
      read: (channelId, options) => whatsapp.getChannelMessages(channelId, options),
      isReady: () => Boolean(whatsapp.isReady),
      account: () => ({ id: whatsapp.me?.wid?._serialized || null, type: 'root', userId: null })
    });

  const findRow = async (id) => {
    if (!/^[1-9]\d{0,8}$/.test(String(id))) throw new ValidationError('Webhook not found', 404);
    const result = await database.query('SELECT * FROM channel_webhooks WHERE id = $1', [id]);
    if (!result.rows[0]) throw new ValidationError('Webhook not found', 404);
    return result.rows[0];
  };

  const validateUrl = async (url) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || url.length > 2000) {
      throw new ValidationError('url must be an http(s) URL');
    }
    if (!await isUrlSafe(url)) {
      throw new ValidationError('url must resolve to a public address (private and local networks are blocked)');
    }
    return url;
  };

  const validateAuthorization = (value) => {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || value.length > 2000 || !/^[\x20-\x7e]+$/.test(value)) {
      throw new ValidationError('authorization must be a single-line header value');
    }
    return value;
  };

  const validateBoolean = (value, name) => {
    if (typeof value !== 'boolean') throw new ValidationError(`${name} must be true or false`);
    return value;
  };

  // The current newest post, used so that only later posts are forwarded.
  const readHead = async (sessionUserId, channelId) => {
    const result = await sessionFor(sessionUserId).read(channelId, { limit: 1 });
    if (!result.messages.length && result.hasMore) {
      throw new ValidationError('Channel history is still loading, try again shortly', 503);
    }
    return { serverId: result.messages[0]?.serverId || 0, name: result.channel?.name || null };
  };

  const buildPayload = (row, event, channel, message) => ({
    event,
    deliveryId: `${row.id}:${message.id}`,
    webhookId: row.id,
    sentAt: new Date().toISOString(),
    account: sessionFor(row.session_user_id).account(),
    channel,
    message
  });

  const send = (row, payload) => deliver({
    url: row.url,
    secret: row.signing_secret,
    authorization: row.authorization_header,
    payload
  });

  const recordFailure = async (row, error) => {
    const failures = row.consecutive_failures + 1;
    await database.query(
      `UPDATE channel_webhooks
       SET consecutive_failures = $1, last_error = $2, next_attempt_at = NOW() + make_interval(secs => $3)
       WHERE id = $4 AND revision = $5`,
      [failures, String(error.message).slice(0, 500), backoffSeconds(failures), row.id, row.revision]
    );
    console.warn(`[CHANNEL WEBHOOK] #${row.id} failed (attempt ${failures}): ${error.message}`);
  };

  const deliverPending = async (id) => {
    const result = await database.query(
      `SELECT * FROM channel_webhooks
       WHERE id = $1 AND is_enabled AND (next_attempt_at IS NULL OR next_attempt_at <= NOW())`,
      [id]
    );
    const row = result.rows[0];
    if (!row) return;

    // A session that isn't running isn't the receiver's fault; the next sweep retries.
    const session = sessionFor(row.session_user_id);
    if (!session.isReady()) return;

    let cursor = Number(row.last_server_id);
    try {
      for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch += 1) {
        const page = await session.read(row.channel_id, { limit: BATCH_SIZE, after: cursor });
        for (const message of page.messages) {
          await send(row, buildPayload(row, 'channel.message', page.channel, message));
          cursor = message.serverId;
          // No row means the webhook was changed, disabled or deleted meanwhile.
          const updated = await database.query(
            `UPDATE channel_webhooks
             SET last_server_id = $1, delivered_count = delivered_count + 1, last_delivered_at = NOW(),
                 consecutive_failures = 0, next_attempt_at = NULL, last_error = NULL
             WHERE id = $2 AND revision = $3 RETURNING id`,
            [cursor, row.id, row.revision]
          );
          if (!updated.rows.length) return;
          row.consecutive_failures = 0;
        }
        if (!page.hasMore || !page.messages.length) return;
      }
    } catch (err) {
      // A disconnected session isn't the receiver's fault; the next sweep retries.
      if (err.message.includes('not ready')) return;
      await recordFailure(row, err);
    }
  };

  // One delivery run per webhook at a time, which keeps posts in order.
  const processWebhook = async (id) => {
    if (running.has(id)) {
      rerun.add(id);
      return;
    }
    running.add(id);
    try {
      do {
        rerun.delete(id);
        await deliverPending(id);
      } while (rerun.has(id));
    } catch (err) {
      console.error(`[CHANNEL WEBHOOK] #${id} error:`, err.message);
    } finally {
      running.delete(id);
    }
  };

  // With a channelId, only that channel's webhooks on the given session
  // (null for the root account); without one, every enabled webhook.
  const processWhere = async (channelId = null, sessionUserId = null) => {
    try {
      const result = await database.query(
        `SELECT id FROM channel_webhooks
         WHERE is_enabled AND ($1::text IS NULL OR (channel_id = $1 AND session_user_id IS NOT DISTINCT FROM $2::int))`,
        [channelId, sessionUserId]
      );
      await Promise.all(result.rows.map((row) => processWebhook(row.id)));
    } catch (err) {
      console.error('[CHANNEL WEBHOOK] Sweep error:', err.message);
    }
  };

  const notify = (channelId, sessionUserId = null) => {
    const key = `${sessionUserId ?? 'root'}:${channelId}`;
    if (pendingEvents.has(key)) return;
    pendingEvents.set(key, setTimeout(() => {
      pendingEvents.delete(key);
      processWhere(channelId, sessionUserId);
    }, EVENT_DELAY_MS));
  };

  const parseSessionUserId = (value) => {
    if (value === undefined || value === null || value === '') return null;
    if (!/^[1-9]\d{0,8}$/.test(String(value))) throw new ValidationError('userId must be a positive integer');
    return Number(value);
  };

  return {
    process: processWebhook,
    sweep: () => processWhere(),
    notify,

    start() {
      whatsapp.onChannelPost((channelId) => notify(channelId, null));
      userWhatsapp.onChannelPost((channelId, userId) => notify(channelId, userId));
      setInterval(() => processWhere(), SWEEP_INTERVAL_MS).unref();
      console.log('[CHANNEL WEBHOOK] Service started');
    },

    // `scope` is 'root', a user ID, or omitted for every webhook.
    async list(scope) {
      const filter = scope === undefined || scope === '' ? undefined : scope === 'root' ? null : parseSessionUserId(scope);
      const result = await database.query(
        'SELECT * FROM channel_webhooks WHERE ($1::boolean OR session_user_id IS NOT DISTINCT FROM $2::int) ORDER BY id',
        [filter === undefined, filter ?? null]
      );
      return result.rows.map(present);
    },

    async create({ channelId, url, authorization, enabled = true, userId } = {}) {
      const jid = normalizeChannelId(channelId);
      const sessionUserId = parseSessionUserId(userId);
      if (sessionUserId) {
        const user = await database.query('SELECT 1 FROM users WHERE id = $1', [sessionUserId]);
        if (!user.rows.length) throw new ValidationError('User not found', 404);
      }
      if (!jid) throw new ValidationError('A valid channelId is required');
      await validateUrl(url);
      const header = validateAuthorization(authorization);
      validateBoolean(enabled, 'enabled');

      const head = await readHead(sessionUserId, jid);
      const secret = newSecret();
      const result = await database.query(
        `INSERT INTO channel_webhooks
           (channel_id, channel_name, url, signing_secret, authorization_header, is_enabled, last_server_id, session_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT DO NOTHING RETURNING *`,
        [jid, head.name, url, secret, header, enabled, head.serverId, sessionUserId]
      );
      if (!result.rows[0]) throw new ValidationError('This channel already has a webhook for that URL', 409);
      return { ...present(result.rows[0]), secret };
    },

    async update(id, { url, authorization, enabled, rotateSecret, skipBacklog } = {}) {
      const row = await findRow(id);
      const next = {
        url: url === undefined ? row.url : await validateUrl(url),
        header: authorization === undefined ? row.authorization_header : validateAuthorization(authorization),
        enabled: enabled === undefined ? row.is_enabled : validateBoolean(enabled, 'enabled'),
        secret: rotateSecret === true ? newSecret() : row.signing_secret,
        cursor: Number(row.last_server_id)
      };
      // Posts made while a webhook was switched off are not replayed.
      if (skipBacklog === true || (next.enabled && !row.is_enabled)) {
        next.cursor = (await readHead(row.session_user_id, row.channel_id)).serverId;
      }

      let result;
      try {
        // GREATEST keeps the cursor from moving back if a delivery finished meanwhile.
        result = await database.query(
          `UPDATE channel_webhooks
           SET url = $1, authorization_header = $2, is_enabled = $3, signing_secret = $4,
               last_server_id = GREATEST(last_server_id, $5), revision = revision + 1,
               consecutive_failures = 0, next_attempt_at = NULL, last_error = NULL
           WHERE id = $6 RETURNING *`,
          [next.url, next.header, next.enabled, next.secret, next.cursor, row.id]
        );
      } catch (err) {
        if (err.code === '23505') throw new ValidationError('This channel already has a webhook for that URL', 409);
        throw err;
      }
      if (!result.rows[0]) throw new ValidationError('Webhook not found', 404);
      return { ...present(result.rows[0]), ...(rotateSecret === true ? { secret: next.secret } : {}) };
    },

    async remove(id) {
      const row = await findRow(id);
      await database.query('DELETE FROM channel_webhooks WHERE id = $1', [row.id]);
    },

    // Sends a sample event so the receiver can be checked without a new post.
    async test(id) {
      const row = await findRow(id);
      const channel = { id: row.channel_id, name: row.channel_name, role: null, inviteLink: null };
      const message = {
        id: `test_${Date.now()}`, serverId: 0, timestamp: Math.floor(Date.now() / 1000), type: 'chat',
        fromMe: false, text: 'Webhook test message', media: null, poll: null, edited: false,
        viewCount: null, forwardsCount: null
      };
      try {
        const status = await send(row, buildPayload(row, 'channel.test', channel, message));
        return { success: true, status };
      } catch (err) {
        return { success: false, error: err.message };
      }
    }
  };
};

module.exports = createChannelWebhookService();
module.exports.createChannelWebhookService = createChannelWebhookService;
module.exports.backoffSeconds = backoffSeconds;
