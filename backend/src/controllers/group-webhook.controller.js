const groupWebhookService = require('../services/group-webhook.service');

const handle = (action) => async (req, res) => {
  try {
    await action(req, res);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    if (err.message.includes('not ready')) {
      res.set('Retry-After', '5');
      return res.status(503).json({ error: err.message });
    }
    if (err.message.includes('Group not found')) return res.status(404).json({ error: err.message });
    console.error('[GROUP WEBHOOK CONTROLLER] error:', err.message);
    return res.status(500).json({ error: 'Group webhook request failed' });
  }
};

module.exports = {
  list: handle(async (req, res) => res.json({ success: true, webhooks: await groupWebhookService.list(req.query.userId) })),
  create: handle(async (req, res) => res.status(201).json({ success: true, webhook: await groupWebhookService.create(req.body) })),
  update: handle(async (req, res) => res.json({ success: true, webhook: await groupWebhookService.update(req.params.id, req.body) })),
  remove: handle(async (req, res) => {
    await groupWebhookService.remove(req.params.id);
    res.json({ success: true });
  }),
  test: handle(async (req, res) => res.json(await groupWebhookService.test(req.params.id)))
};
