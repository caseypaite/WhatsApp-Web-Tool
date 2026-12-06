const express = require('express');
const router = express.Router();
const whatsappController = require('../controllers/whatsapp.controller');
const channelWebhookController = require('../controllers/channel-webhook.controller');
const { authenticate, checkRole } = require('../middleware/auth.middleware');

/**
 * External Gateway API (v1) - Clean Endpoints
 * These endpoints are optimized for external integration using API Keys.
 */

// Connection Status
router.get('/status', authenticate, checkRole(['MessagingOnly']), whatsappController.getStatus);

// Subscribed channels and their IDs
router.get('/channels', authenticate, checkRole(['MessagingOnly']), whatsappController.getChannels);

// Posts in a subscribed channel
router.get('/channels/:channelId/messages', authenticate, checkRole(['MessagingOnly']), whatsappController.getChannelMessages);

// Channel webhooks: forward new posts of a root-account channel to a remote API (root admin only)
router.get('/channel-webhooks', authenticate, checkRole(['Admin']), channelWebhookController.list);
router.post('/channel-webhooks', authenticate, checkRole(['Admin']), channelWebhookController.create);
router.put('/channel-webhooks/:id', authenticate, checkRole(['Admin']), channelWebhookController.update);
router.delete('/channel-webhooks/:id', authenticate, checkRole(['Admin']), channelWebhookController.remove);
router.post('/channel-webhooks/:id/test', authenticate, checkRole(['Admin']), channelWebhookController.test);

// Universal Broadcast (Multiple targets: individual, group, or channel)
router.post('/broadcast', authenticate, checkRole(['MessagingOnly']), whatsappController.broadcast);

// Native WhatsApp Polls
router.post('/poll', authenticate, checkRole(['MessagingOnly']), whatsappController.sendPoll);

// Targeted Messaging
router.post('/message/single', authenticate, checkRole(['MessagingOnly']), whatsappController.sendSingleMessage);
router.post('/message/group', authenticate, checkRole(['MessagingOnly']), whatsappController.groupMessage);
router.post('/message/channel', authenticate, checkRole(['MessagingOnly']), whatsappController.channelPost);

module.exports = router;
