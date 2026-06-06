const express = require('express');
const router = express.Router();
const whatsappController = require('../controllers/whatsapp.controller');
const { authenticate, checkRole, checkWhatsappPermission } = require('../middleware/auth.middleware');

/**
 * All WhatsApp routes are restricted to Admin, except status and messaging
 */
router.get('/status', authenticate, whatsappController.getStatus);
router.get('/session/logs', authenticate, whatsappController.getSessionLogs);
router.post('/session/start', authenticate, whatsappController.startSession);
router.get('/chats', authenticate, whatsappController.getChats);
router.get('/contacts', authenticate, whatsappController.getContacts);
router.post('/logout', authenticate, whatsappController.logout);
router.post('/reinitialize', authenticate, checkRole(['Admin']), whatsappController.reinitialize);
router.post('/request-pairing-code', authenticate, whatsappController.requestPairingCode);
router.post('/send-test', authenticate, checkRole(['MessagingOnly']), whatsappController.sendTestMessage);
router.post('/send-message', authenticate, checkRole(['MessagingOnly']), whatsappController.sendSingleMessage);
router.post('/broadcast', authenticate, checkRole(['MessagingOnly']), whatsappController.broadcast);

// New Management Routes
router.post('/groups', authenticate, checkWhatsappPermission, whatsappController.createGroup);
router.post('/channels', authenticate, checkWhatsappPermission, whatsappController.createChannel);
router.post('/request-delete-otp', authenticate, checkWhatsappPermission, whatsappController.requestDeletionOtp);
router.post('/confirm-delete', authenticate, checkWhatsappPermission, whatsappController.confirmDelete);

// Advanced Group Management Routes
router.get('/groups/:id/metadata', authenticate, checkWhatsappPermission, whatsappController.getGroupMetadata);
router.post('/groups/:id/promote', authenticate, checkWhatsappPermission, whatsappController.promoteAdmin);
router.post('/groups/:id/demote', authenticate, checkWhatsappPermission, whatsappController.demoteAdmin);
router.post('/groups/:id/remove', authenticate, checkWhatsappPermission, whatsappController.removeParticipant);
router.post('/groups/:id/add', authenticate, checkWhatsappPermission, whatsappController.addParticipant);
router.get('/groups/:id/join-requests', authenticate, checkWhatsappPermission, whatsappController.getJoinRequests);
router.post('/groups/:id/approve', authenticate, checkWhatsappPermission, whatsappController.approveJoinRequest);
router.post('/groups/:id/reject', authenticate, checkWhatsappPermission, whatsappController.rejectJoinRequest);
router.post('/groups/:id/toggle-greetings', authenticate, checkWhatsappPermission, whatsappController.toggleGreetings);

// Interaction Routes
router.post('/poll', authenticate, checkRole(['MessagingOnly']), whatsappController.sendPoll);
router.post('/group/message', authenticate, checkRole(['MessagingOnly']), whatsappController.groupMessage);
router.post('/channel/post', authenticate, checkRole(['MessagingOnly']), whatsappController.channelPost);

module.exports = router;
