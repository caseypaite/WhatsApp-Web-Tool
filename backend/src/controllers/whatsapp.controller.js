const whatsappService = require('../services/whatsapp.service');
const { resolveWhatsappTarget } = require('../services/whatsapp-session-resolver');
const otpService = require('../services/otp.service');
const db = require('../config/db');
const { normalizeChannelId, parsePageQuery } = require('../utils/channels');
const { normalizeGroupId, parseGroupPageQuery } = require('../utils/groups');

const sendChannelReadError = (res, err, handler, message) => {
  if (err.message.includes('not ready')) {
    res.set('Retry-After', '5');
    return res.status(503).json({ error: err.message });
  }
  console.error(`[WHATSAPP CONTROLLER] ${handler} error:`, err.message);
  return res.status(500).json({ error: message });
};

const whatsappController = {
  // ... existing methods

  startSession: async (req, res) => {
    try {
      const target = resolveWhatsappTarget(req);
      if (target.isUserScoped) {
        const status = await target.service.startSession(target.sessionUserId);
        return res.json(status);
      }

      await whatsappService.initialize();
      return res.json(await whatsappService.getStatus());
    } catch (err) {
      console.error('[WHATSAPP CONTROLLER] Error starting session:', err.message);
      res.status(500).json({ error: err.message });
    }
  },
  
  createGroup: async (req, res) => {
    try {
      const { name, participants } = req.body;
      if (!name) return res.status(400).json({ error: 'Group name is required' });
      const target = resolveWhatsappTarget(req);
      const result = target.isUserScoped
        ? await target.service.createGroup(target.sessionUserId, name, participants || [])
        : await whatsappService.createGroup(name, participants || []);
      const gid = result.gid?._serialized || result.gid;
      
      // Sync WA JID back to system groups if name matches
      if (gid) {
        await db.query('UPDATE groups SET wa_jid = $1 WHERE name = $2', [gid, name]);
      }

      res.json({ success: true, gid });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  createChannel: async (req, res) => {
    try {
      const { name, description } = req.body;
      if (!name) return res.status(400).json({ error: 'Channel name is required' });
      const target = resolveWhatsappTarget(req);
      const result = target.isUserScoped
        ? await target.service.createChannel(target.sessionUserId, name, description || '')
        : await whatsappService.createChannel(name, description || '');
      const channelId = result.nid?._serialized || result.nid || result.id?._serialized || result.id;
      res.json({ success: true, id: channelId });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  requestDeletionOtp: async (req, res) => {
    try {
      const target = resolveWhatsappTarget(req);
      let phone;
      if (target.isUserScoped) {
        const status = await target.service.getStatus(target.sessionUserId);
        if (!status.me) return res.status(400).json({ error: 'WhatsApp account not connected' });
        phone = status.me.wid.user;
      } else {
        if (!whatsappService.me) return res.status(400).json({ error: 'WhatsApp account not connected' });
        phone = whatsappService.me.wid.user;
      }
      
      const result = await otpService.generateAndSendOtp(null, phone, 'deletion');
      res.json({ success: true, message: 'OTP sent to WhatsApp' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  confirmDelete: async (req, res) => {
    try {
      const { id, type, otp } = req.body; // type: 'group' or 'channel'
      if (!id || !type || !otp) return res.status(400).json({ error: 'Missing parameters' });
      
      const target = resolveWhatsappTarget(req);
      let phone;
      if (target.isUserScoped) {
        const status = await target.service.getStatus(target.sessionUserId);
        if (!status.me) return res.status(400).json({ error: 'WhatsApp account not connected' });
        phone = status.me.wid.user;
      } else {
        if (!whatsappService.me) return res.status(400).json({ error: 'WhatsApp account not connected' });
        phone = whatsappService.me.wid.user;
      }

      const isValid = await otpService.verifyOtp(phone, otp);
      if (!isValid) return res.status(400).json({ error: 'Invalid OTP' });

      if (type === 'group') {
        if (target.isUserScoped) {
          await target.service.deleteGroup(target.sessionUserId, id);
        } else {
          await whatsappService.deleteGroup(id);
        }
      } else {
        if (target.isUserScoped) {
          await target.service.deleteChannel(target.sessionUserId, id);
        } else {
          await whatsappService.deleteChannel(id);
        }
      }

      res.json({ success: true, message: `${type} deleted successfully` });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  // Get connection status and QR if available
  getStatus: async (req, res) => {
    try {
      const target = resolveWhatsappTarget(req);
      const status = target.isUserScoped
        ? await target.service.getStatus(target.sessionUserId)
        : await target.service.getStatus();

      // If runtime says NOT READY, but status is CONNECTED, it's inconsistent
      if (!status.ready && status.status === 'CONNECTED') {
        status.status = 'AUTHENTICATING';
      }

      res.json(status);
    } catch (err) {
      console.error('[WHATSAPP CONTROLLER] Error getting status:', err.message);
      res.status(500).json({ error: 'Failed to get status' });
    }
  },

  getSessionLogs: async (req, res) => {
    try {
      const limit = Number.parseInt(req.query?.limit, 10);
      const resolvedLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 50;
      const target = resolveWhatsappTarget(req);
      const logs = target.isUserScoped
        ? await target.service.getSessionLogs(target.sessionUserId, resolvedLimit)
        : await target.service.getSessionLogs(resolvedLimit);
      res.json(logs);
    } catch (err) {
      console.error('[WHATSAPP CONTROLLER] Error getting session logs:', err.message);
      res.status(500).json({ error: 'Failed to get WhatsApp session logs' });
    }
  },

  // Manual Logout
  logout: async (req, res) => {
    try {
      const target = resolveWhatsappTarget(req);
      if (target.isUserScoped) {
        await target.service.logout(target.sessionUserId);
      } else {
        await target.service.logout();
      }
      res.json({ message: 'Logged out successfully' });
    } catch (err) {
      res.status(500).json({ error: 'Failed to logout' });
    }
  },

  // Manual Initialization
  reinitialize: async (req, res) => {
    try {
      await whatsappService.reinitialize();
      res.json({ message: 'Re-initialization started' });
    } catch (err) {
      res.status(500).json({ error: 'Failed to reinitialize' });
    }
  },

  requestPairingCode: async (req, res) => {
    try {
      const { phoneNumber } = req.body;
      if (!phoneNumber) return res.status(400).json({ error: 'Phone number is required' });
      const target = resolveWhatsappTarget(req);
      const code = target.isUserScoped
        ? await target.service.requestPairingCode(target.sessionUserId, phoneNumber)
        : await target.service.requestPairingCode(phoneNumber);
      res.json({ success: true, code });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  // Get Chats
  getChats: async (req, res) => {
    try {
      const target = resolveWhatsappTarget(req);
      const chats = target.isUserScoped
        ? await target.service.getChats(target.sessionUserId)
        : await target.service.getChats();
      res.json(chats);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch chats' });
    }
  },

  // List every channel the session's account is subscribed to
  getChannels: async (req, res) => {
    try {
      const target = resolveWhatsappTarget(req);
      const channels = target.isUserScoped
        ? await target.service.getSubscribedChannels(target.sessionUserId)
        : await target.service.getSubscribedChannels();
      res.json({ success: true, count: channels.length, channels });
    } catch (err) {
      sendChannelReadError(res, err, 'getChannels', 'Failed to fetch channels');
    }
  },

  // Page through a subscribed channel's posts, newest first
  getChannelMessages: async (req, res) => {
    const channelId = normalizeChannelId(req.params.channelId);
    if (!channelId) return res.status(400).json({ error: 'Invalid channel ID' });
    const page = parsePageQuery(req.query);
    if (page.error) return res.status(400).json({ error: page.error });

    try {
      const target = resolveWhatsappTarget(req);
      const result = target.isUserScoped
        ? await target.service.getChannelMessages(target.sessionUserId, channelId, page)
        : await target.service.getChannelMessages(channelId, page);
      const { messages, hasMore, nextBefore } = result;
      res.json({ success: true, channelId, count: messages.length, messages, hasMore, nextBefore });
    } catch (err) {
      if (err.message.includes('Channel not found')) return res.status(404).json({ error: err.message });
      sendChannelReadError(res, err, 'getChannelMessages', 'Failed to fetch channel messages');
    }
  },

  // Page through a group's messages, newest first
  getGroupMessages: async (req, res) => {
    const groupId = normalizeGroupId(req.params.groupId);
    if (!groupId) return res.status(400).json({ error: 'Invalid group ID' });
    const page = parseGroupPageQuery(req.query);
    if (page.error) return res.status(400).json({ error: page.error });

    try {
      const target = resolveWhatsappTarget(req);
      // Group chats are private: on the root account, messaging-only keys can't read them.
      if (!target.isUserScoped && !req.user?.roles?.includes('Admin')) {
        return res.status(403).json({ error: 'Forbidden', message: 'Reading root account groups requires Admin.' });
      }
      const result = target.isUserScoped
        ? await target.service.getGroupMessages(target.sessionUserId, groupId, page)
        : await target.service.getGroupMessages(groupId, page);
      const { group, messages, hasMore, nextBefore } = result;
      res.json({ success: true, groupId, groupName: group.name, count: messages.length, messages, hasMore, nextBefore });
    } catch (err) {
      if (err.message.includes('Group not found')) return res.status(404).json({ error: err.message });
      sendChannelReadError(res, err, 'getGroupMessages', 'Failed to fetch group messages');
    }
  },

  // Get Contacts
  getContacts: async (req, res) => {
    try {
      const target = resolveWhatsappTarget(req);
      const contacts = target.isUserScoped
        ? await target.service.getContacts(target.sessionUserId)
        : await target.service.getContacts();
      res.json(contacts);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch contacts' });
    }
  },

  // Test message
  sendTestMessage: async (req, res) => {
    const { number, message } = req.body;
    try {
      const target = resolveWhatsappTarget(req);
      const result = target.isUserScoped
        ? await target.service.sendMessage(target.sessionUserId, number, message, null, { userId: req.user?.id, apiKeyName: req.user?.apiKeyName })
        : await target.service.sendMessage(number, message, null, { userId: req.user?.id, apiKeyName: req.user?.apiKeyName });
      res.json({ success: true, messageId: result?.id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  sendSingleMessage: async (req, res) => {
    try {
      const { number, id, message, mediaUrl, mediaType } = req.body;
      const targetNumber = number || id;
      if (!targetNumber || !message) return res.status(400).json({ error: 'Target number (number/id) and message are required' });
      
      let mediaOptions = null;
      if (mediaUrl) {
        mediaOptions = { url: mediaUrl, type: mediaType || 'image' };
      }

      const target = resolveWhatsappTarget(req);
      const result = target.isUserScoped
        ? await target.service.sendMessage(target.sessionUserId, targetNumber, message, mediaOptions, { raw: true, userId: req.user?.id, apiKeyName: req.user?.apiKeyName })
        : await target.service.sendMessage(targetNumber, message, mediaOptions, { raw: true, userId: req.user?.id, apiKeyName: req.user?.apiKeyName });
      res.json({ success: true, messageId: result?.id?._serialized || result?.id });
    } catch (err) {
      if (err.message.includes('not ready')) {
        res.set('Retry-After', '5');
        return res.status(503).json({ error: err.message });
      }
      res.status(500).json({ error: err.message });
    }
  },

  broadcast: async (req, res) => {
    try {
      const { targets, message, templateId, mediaUrl, mediaType } = req.body; // targets: [{id, type}]
      if (!targets || !targets.length) return res.status(400).json({ error: 'No targets specified' });
      
      let finalMessage = message;
      let mediaOptions = null;

      // If custom media is provided directly
      if (mediaUrl) {
        mediaOptions = { url: mediaUrl, type: mediaType || 'image' };
      }

      // If template is used, it overrides custom media/message if template has them
      if (templateId) {
        const tplRes = await db.query('SELECT * FROM message_templates WHERE id = $1', [templateId]);
        
        if (tplRes.rows.length > 0) {
          const tpl = tplRes.rows[0];
          finalMessage = tpl.content;
          if (tpl.media_url) {
            mediaOptions = { url: tpl.media_url, type: tpl.media_type };
          }
        }
      }

      if (!finalMessage) return res.status(400).json({ error: 'Message content is empty' });

      const results = { success: [], failed: [] };

      const resolvedTarget = resolveWhatsappTarget(req);

      for (const target of targets) {
        try {
          if (resolvedTarget.isUserScoped) {
            await resolvedTarget.service.sendMessage(
              resolvedTarget.sessionUserId,
              target.id,
              finalMessage,
              mediaOptions,
              { type: target.type, raw: true, userId: req.user?.id, apiKeyName: req.user?.apiKeyName }
            );
          } else {
            await resolvedTarget.service.sendMessage(
              target.id,
              finalMessage,
              mediaOptions,
              { type: target.type, raw: true, userId: req.user?.id, apiKeyName: req.user?.apiKeyName }
            );
          }
          results.success.push(target.id);
        } catch (err) {
          results.failed.push({ id: target.id, error: err.message });
        }
      }

      res.json({ success: true, results });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  // Advanced Group Management
  getGroupMetadata: async (req, res) => {
    try {
      const { id } = req.params;
      const target = resolveWhatsappTarget(req);
      const metadata = target.isUserScoped
        ? await target.service.getGroupMetadata(target.sessionUserId, id)
        : await whatsappService.getGroupMetadata(id);
      res.json(metadata);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  promoteAdmin: async (req, res) => {
    try {
      const { id } = req.params;
      const { participantId } = req.body;
      const target = resolveWhatsappTarget(req);
      if (target.isUserScoped) {
        await target.service.promoteAdmin(target.sessionUserId, id, participantId);
      } else {
        await whatsappService.promoteAdmin(id, participantId);
      }
      res.json({ success: true, message: 'Participant promoted to admin' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  demoteAdmin: async (req, res) => {
    try {
      const { id } = req.params;
      const { participantId } = req.body;
      const target = resolveWhatsappTarget(req);
      if (target.isUserScoped) {
        await target.service.demoteAdmin(target.sessionUserId, id, participantId);
      } else {
        await whatsappService.demoteAdmin(id, participantId);
      }
      res.json({ success: true, message: 'Participant demoted' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  removeParticipant: async (req, res) => {
    try {
      const { id } = req.params;
      const { participantId } = req.body;
      const target = resolveWhatsappTarget(req);
      if (target.isUserScoped) {
        await target.service.removeParticipant(target.sessionUserId, id, participantId);
      } else {
        await whatsappService.removeParticipant(id, participantId);
      }
      res.json({ success: true, message: 'Participant removed' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  addParticipant: async (req, res) => {
    try {
      const { id } = req.params;
      const { participantId } = req.body;
      const target = resolveWhatsappTarget(req);
      if (target.isUserScoped) {
        await target.service.addParticipant(target.sessionUserId, id, participantId);
      } else {
        await whatsappService.addParticipant(id, participantId);
      }
      res.json({ success: true, message: 'Participant added' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  getJoinRequests: async (req, res) => {
    try {
      const { id } = req.params;
      const target = resolveWhatsappTarget(req);
      const requests = target.isUserScoped
        ? await target.service.getJoinRequests(target.sessionUserId, id)
        : await whatsappService.getJoinRequests(id);
      res.json(requests);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  approveJoinRequest: async (req, res) => {
    try {
      const { id } = req.params;
      const { participantId } = req.body;
      const target = resolveWhatsappTarget(req);
      if (target.isUserScoped) {
        await target.service.approveJoinRequest(target.sessionUserId, id, participantId);
      } else {
        await whatsappService.approveJoinRequest(id, participantId);
      }
      res.json({ success: true, message: 'Join request approved' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  rejectJoinRequest: async (req, res) => {
    try {
      const { id } = req.params;
      const { participantId } = req.body;
      const target = resolveWhatsappTarget(req);
      if (target.isUserScoped) {
        await target.service.rejectJoinRequest(target.sessionUserId, id, participantId);
      } else {
        await whatsappService.rejectJoinRequest(id, participantId);
      }
      res.json({ success: true, message: 'Join request rejected' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  toggleGreetings: async (req, res) => {
    try {
      const { id } = req.params; // wa_jid
      const { enabled } = req.body; // optional: explicit state
      console.log(`[WHATSAPP CONTROLLER] Toggle greetings request for ${id}, explicit enabled: ${enabled}`);
      
      // 1. Check if group exists in portal
      const groupRes = await db.query('SELECT id, name, greetings_enabled FROM groups WHERE wa_jid = $1', [id]);
      
      let finalEnabled = enabled;
      const target = resolveWhatsappTarget(req);

      if (groupRes.rows.length === 0) {
        console.log(`[WHATSAPP CONTROLLER] Group ${id} not in DB, fetching metadata...`);
        // Create it
        const metadata = target.isUserScoped
          ? await target.service.getGroupMetadata(target.sessionUserId, id)
          : await whatsappService.getGroupMetadata(id);
        const name = metadata.subject || 'WhatsApp Group';
        
        if (finalEnabled === undefined) {
          const settingsService = require('../services/settings.service');
          const globalEnabled = await settingsService.get('group_greeting_enabled') === 'true';
          finalEnabled = !globalEnabled;
        }

        console.log(`[WHATSAPP CONTROLLER] Inserting new group ${id} with greetings: ${finalEnabled}`);
        await db.query(
          'INSERT INTO groups (name, wa_jid, greetings_enabled) VALUES ($1, $2, $3)',
          [name, id, finalEnabled]
        );
      } else {
        const group = groupRes.rows[0];
        console.log(`[WHATSAPP CONTROLLER] Group ${id} found, current greetings_enabled: ${group.greetings_enabled}`);
        if (finalEnabled === undefined) {
          if (group.greetings_enabled === null) {
            const settingsService = require('../services/settings.service');
            const globalEnabled = await settingsService.get('group_greeting_enabled') === 'true';
            finalEnabled = !globalEnabled;
          } else {
            finalEnabled = !group.greetings_enabled;
          }
        }
        console.log(`[WHATSAPP CONTROLLER] Updating group ${id} greetings to: ${finalEnabled}`);
        await db.query('UPDATE groups SET greetings_enabled = $1 WHERE wa_jid = $2', [finalEnabled, id]);
      }

      res.json({ success: true, greetingsEnabled: finalEnabled });
    } catch (err) {
      console.error('[WHATSAPP CONTROLLER] Toggle greetings error:', err.message);
      res.status(500).json({ error: err.message });
    }
  },

  sendPoll: async (req, res) => {
    try {
      const { chatId, question, options, allowMultiple } = req.body;
      if (!chatId || !question || !options) return res.status(400).json({ error: 'Missing parameters' });
      const target = resolveWhatsappTarget(req);
      const result = target.isUserScoped
        ? await target.service.sendPoll(target.sessionUserId, chatId, question, options, allowMultiple, { userId: req.user?.id, apiKeyName: req.user?.apiKeyName })
        : await target.service.sendPoll(chatId, question, options, allowMultiple, { userId: req.user?.id, apiKeyName: req.user?.apiKeyName });
      res.json({ success: true, messageId: result?.id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  groupMessage: async (req, res) => {
    try {
      const { groupId, number, id, message, mediaUrl, mediaType } = req.body;
      const targetId = groupId || number || id;
      if (!targetId || !message) return res.status(400).json({ error: 'Target ID (groupId/number/id) and message are required' });
      
      let mediaOptions = null;
      if (mediaUrl) {
        mediaOptions = { url: mediaUrl, type: mediaType || 'image' };
      }

      const target = resolveWhatsappTarget(req);
      const result = target.isUserScoped
        ? await target.service.sendMessage(target.sessionUserId, targetId, message, mediaOptions, { type: 'group', raw: true, userId: req.user?.id, apiKeyName: req.user?.apiKeyName })
        : await target.service.sendMessage(targetId, message, mediaOptions, { type: 'group', raw: true, userId: req.user?.id, apiKeyName: req.user?.apiKeyName });
      res.json({ success: true, messageId: result?.id?._serialized || result?.id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  channelPost: async (req, res) => {
    try {
      const { channelId, number, id, message, mediaUrl, mediaType } = req.body;
      const targetId = channelId || number || id;
      if (!targetId || !message) return res.status(400).json({ error: 'Target ID (channelId/number/id) and message are required' });
      
      let mediaOptions = null;
      if (mediaUrl) {
        mediaOptions = { url: mediaUrl, type: mediaType || 'image' };
      }

      const target = resolveWhatsappTarget(req);
      const result = target.isUserScoped
        ? await target.service.sendMessage(target.sessionUserId, targetId, message, mediaOptions, { type: 'channel', raw: true, userId: req.user?.id, apiKeyName: req.user?.apiKeyName })
        : await target.service.sendMessage(targetId, message, mediaOptions, { type: 'channel', raw: true, userId: req.user?.id, apiKeyName: req.user?.apiKeyName });
      res.json({ success: true, messageId: result?.id?._serialized || result?.id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
};

module.exports = whatsappController;
