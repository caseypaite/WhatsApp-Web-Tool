/**
 * Forwards new messages of groups to remote HTTP endpoints, for the root
 * WhatsApp account or for a user-linked session.
 *
 * Group messages have no server-side sequence number to resume from, so each
 * live message is queued in the database and removed only after the receiver
 * answers 2xx. Delivery is in order and at least once. Messages that arrive
 * while the watched session is offline may never reach the queue.
 */
const db = require('../config/db');
const whatsappService = require('./whatsapp.service');
const userWhatsappService = require('./user-whatsapp.service');
const safeFetch = require('../utils/safe-fetch');
const { postWebhook } = require('../utils/webhook-delivery');
const { normalizeGroupId, isGroupContent, formatGroupMessage } = require('../utils/groups');
const {
  ValidationError, backoffSeconds, newSecret, validateUrl, validateAuthorization, validateBoolean, parseSessionUserId
} = require('../utils/webhook-config');

const SWEEP_INTERVAL_MS = 60000;
const MAX_PER_RUN = 100;
const MAX_QUEUED = 1000; // per webhook; the oldest are dropped beyond this

// Secrets are never echoed back, except a signing secret at the moment it is issued.
const present = (row) => ({
  id: row.id,
  groupId: row.group_id,
  groupName: row.group_name,
  sessionUserId: row.session_user_id,
  account: row.session_user_id ? 'user' : 'root',
  url: row.url,
  enabled: row.is_enabled,
  hasAuthorization: Boolean(row.authorization_header),
  deliveredCount: row.delivered_count,
  queuedCount: Number(row.queued_count || 0),
  consecutiveFailures: row.consecutive_failures,
  nextAttemptAt: row.next_attempt_at,
  lastDeliveredAt: row.last_delivered_at,
  lastError: row.last_error,
  createdAt: row.created_at
});

const createGroupWebhookService = ({
  database = db,
  whatsapp = whatsappService,
  userWhatsapp = userWhatsappService,
  deliver = postWebhook,
  isUrlSafe = safeFetch.isUrlSafe
} = {}) => {
  const running = new Set();
  const rerun = new Set();
  let intake = Promise.resolve();

  const account = (userId) => (userId
    ? { id: userWhatsapp.getAccountId(userId), type: 'user', userId: Number(userId) }
    : { id: whatsapp.me?.wid?._serialized || null, type: 'root', userId: null });

  const readGroup = (userId, groupId) => (userId
    ? userWhatsapp.getGroupMessages(userId, groupId, { limit: 1 })
    : whatsapp.getGroupMessages(groupId, { limit: 1 }));

  const findRow = async (id) => {
    if (!/^[1-9]\d{0,8}$/.test(String(id))) throw new ValidationError('Webhook not found', 404);
    const result = await database.query('SELECT * FROM group_webhooks WHERE id = $1', [id]);
    if (!result.rows[0]) throw new ValidationError('Webhook not found', 404);
    return result.rows[0];
  };

  const send = (row, event, message) => deliver({
    url: row.url,
    secret: row.signing_secret,
    authorization: row.authorization_header,
    payload: {
      event,
      deliveryId: `${row.id}:${message.id}`,
      webhookId: row.id,
      sentAt: new Date().toISOString(),
      account: account(row.session_user_id),
      group: { id: row.group_id, name: row.group_name },
      message
    }
  });

  const deliverPending = async (id) => {
    for (let count = 0; count < MAX_PER_RUN; count += 1) {
      // Re-read each time, so a change, disable or delete takes effect at once.
      const result = await database.query(
        `SELECT w.*, q.id AS queue_id, q.message FROM group_webhooks w
         JOIN group_webhook_queue q ON q.webhook_id = w.id
         WHERE w.id = $1 AND w.is_enabled AND (w.next_attempt_at IS NULL OR w.next_attempt_at <= NOW())
         ORDER BY q.id LIMIT 1`,
        [id]
      );
      const row = result.rows[0];
      if (!row) return;

      try {
        await send(row, 'group.message', row.message);
      } catch (err) {
        const failures = row.consecutive_failures + 1;
        await database.query(
          `UPDATE group_webhooks
           SET consecutive_failures = $1, last_error = $2, next_attempt_at = NOW() + make_interval(secs => $3)
           WHERE id = $4 AND revision = $5`,
          [failures, String(err.message).slice(0, 500), backoffSeconds(failures), row.id, row.revision]
        );
        console.warn(`[GROUP WEBHOOK] #${row.id} failed (attempt ${failures}): ${err.message}`);
        return;
      }

      await database.query('DELETE FROM group_webhook_queue WHERE id = $1', [row.queue_id]);
      await database.query(
        `UPDATE group_webhooks
         SET delivered_count = delivered_count + 1, last_delivered_at = NOW(),
             consecutive_failures = 0, next_attempt_at = NULL, last_error = NULL
         WHERE id = $1 AND revision = $2`,
        [row.id, row.revision]
      );
    }
  };

  // One delivery run per webhook at a time, which keeps messages in order.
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
      console.error(`[GROUP WEBHOOK] #${id} error:`, err.message);
    } finally {
      running.delete(id);
    }
  };

  const sweep = async () => {
    try {
      const result = await database.query('SELECT DISTINCT webhook_id AS id FROM group_webhook_queue');
      await Promise.all(result.rows.map((row) => processWebhook(row.id)));
    } catch (err) {
      console.error('[GROUP WEBHOOK] Sweep error:', err.message);
    }
  };

  const enqueue = async (groupId, data, sessionUserId) => {
    const message = formatGroupMessage(data);
    if (!message.id) return [];
    const result = await database.query(
      `INSERT INTO group_webhook_queue (webhook_id, message_id, message)
       SELECT id, $3, $4::jsonb FROM group_webhooks
       WHERE is_enabled AND group_id = $1 AND session_user_id IS NOT DISTINCT FROM $2::int
       ON CONFLICT DO NOTHING RETURNING webhook_id`,
      [groupId, sessionUserId, message.id, JSON.stringify(message)]
    );
    const ids = result.rows.map((row) => row.webhook_id);
    for (const id of ids) {
      await database.query(
        `DELETE FROM group_webhook_queue WHERE webhook_id = $1 AND id <= (
           SELECT id FROM group_webhook_queue WHERE webhook_id = $1 ORDER BY id DESC OFFSET $2 LIMIT 1)`,
        [id, MAX_QUEUED]
      );
    }
    return ids;
  };

  // Queues a live message. Inserts are chained so they keep arrival order.
  const receive = (groupId, data, sessionUserId = null) => {
    if (!isGroupContent(data)) return intake;
    intake = intake
      .then(() => enqueue(groupId, data, sessionUserId))
      .then((ids) => { ids.forEach((id) => processWebhook(id)); })
      .catch((err) => console.error('[GROUP WEBHOOK] Queue error:', err.message));
    return intake;
  };

  const clearQueue = (id) => database.query('DELETE FROM group_webhook_queue WHERE webhook_id = $1', [id]);

  return {
    process: processWebhook,
    sweep,
    receive,

    start() {
      whatsapp.onGroupMessage((groupId, data) => receive(groupId, data, null));
      userWhatsapp.onGroupMessage((groupId, data, userId) => receive(groupId, data, userId));
      setInterval(sweep, SWEEP_INTERVAL_MS).unref();
      console.log('[GROUP WEBHOOK] Service started');
    },

    // `scope` is 'root', a user ID, or omitted for every webhook.
    async list(scope) {
      const filter = scope === undefined || scope === '' ? undefined : scope === 'root' ? null : parseSessionUserId(scope);
      const result = await database.query(
        `SELECT w.*, (SELECT COUNT(*) FROM group_webhook_queue q WHERE q.webhook_id = w.id) AS queued_count
         FROM group_webhooks w
         WHERE ($1::boolean OR w.session_user_id IS NOT DISTINCT FROM $2::int) ORDER BY w.id`,
        [filter === undefined, filter ?? null]
      );
      return result.rows.map(present);
    },

    async create({ groupId, url, authorization, enabled = true, userId } = {}) {
      const jid = normalizeGroupId(groupId);
      const sessionUserId = parseSessionUserId(userId);
      if (sessionUserId) {
        const user = await database.query('SELECT 1 FROM users WHERE id = $1', [sessionUserId]);
        if (!user.rows.length) throw new ValidationError('User not found', 404);
      }
      if (!jid) throw new ValidationError('A valid groupId is required');
      await validateUrl(url, isUrlSafe);
      const header = validateAuthorization(authorization);
      validateBoolean(enabled, 'enabled');

      // Confirms the session is running and actually has this group.
      const { group } = await readGroup(sessionUserId, jid);
      const secret = newSecret();
      const result = await database.query(
        `INSERT INTO group_webhooks
           (group_id, group_name, url, signing_secret, authorization_header, is_enabled, session_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT DO NOTHING RETURNING *`,
        [jid, group.name?.slice(0, 255) || null, url, secret, header, enabled, sessionUserId]
      );
      if (!result.rows[0]) throw new ValidationError('This group already has a webhook for that URL', 409);
      return { ...present(result.rows[0]), secret };
    },

    async update(id, { url, authorization, enabled, rotateSecret, skipBacklog } = {}) {
      const row = await findRow(id);
      const next = {
        url: url === undefined ? row.url : await validateUrl(url, isUrlSafe),
        header: authorization === undefined ? row.authorization_header : validateAuthorization(authorization),
        enabled: enabled === undefined ? row.is_enabled : validateBoolean(enabled, 'enabled'),
        secret: rotateSecret === true ? newSecret() : row.signing_secret
      };

      let result;
      try {
        result = await database.query(
          `UPDATE group_webhooks
           SET url = $1, authorization_header = $2, is_enabled = $3, signing_secret = $4,
               revision = revision + 1, consecutive_failures = 0, next_attempt_at = NULL, last_error = NULL
           WHERE id = $5 RETURNING *`,
          [next.url, next.header, next.enabled, next.secret, row.id]
        );
      } catch (err) {
        if (err.code === '23505') throw new ValidationError('This group already has a webhook for that URL', 409);
        throw err;
      }
      if (!result.rows[0]) throw new ValidationError('Webhook not found', 404);
      // A disabled webhook keeps no message content around.
      if (!next.enabled || skipBacklog === true) await clearQueue(row.id);
      return { ...present(result.rows[0]), ...(rotateSecret === true ? { secret: next.secret } : {}) };
    },

    async remove(id) {
      const row = await findRow(id);
      await database.query('DELETE FROM group_webhooks WHERE id = $1', [row.id]);
    },

    // Sends a sample event so the receiver can be checked without a new message.
    async test(id) {
      const row = await findRow(id);
      const message = {
        id: `test_${Date.now()}`, timestamp: Math.floor(Date.now() / 1000), type: 'chat', fromMe: false,
        sender: { id: null, phone: null, name: 'Webhook test' }, text: 'Webhook test message',
        media: null, poll: null, edited: false
      };
      try {
        const status = await send(row, 'group.test', message);
        return { success: true, status };
      } catch (err) {
        return { success: false, error: err.message };
      }
    }
  };
};

module.exports = createGroupWebhookService();
module.exports.createGroupWebhookService = createGroupWebhookService;
