const { Client, LocalAuth, MessageMedia, Poll, Channel } = require('whatsapp-web.js');
const { listSubscribedChannels, fetchChannelMessages } = require('../utils/channels');
const { fetchGroupMessages } = require('../utils/groups');

const MANAGED_NEWSLETTER_ROLES = new Set(['admin', 'owner', 'creator']);

const isManagedNewsletterRole = (role) => {
  return typeof role === 'string' && MANAGED_NEWSLETTER_ROLES.has(role.toLowerCase());
};

// Patch Channel structure to prevent crash when channelMetadata is missing
if (Channel && Channel.prototype && Channel.prototype._patch) {
  const oldPatch = Channel.prototype._patch;
  Channel.prototype._patch = function (data) {
    if (data && !data.channelMetadata) {
      data.channelMetadata = {};
    }
    return oldPatch.call(this, data);
  };
}

// Auto-dismiss blocking WhatsApp Web modals (e.g. "What's new on WhatsApp Web"
// onboarding popups) that can appear over the chat UI after a version bump.
// These sit in a `[role="dialog"]` overlay; we only ever click an explicit
// close button or a recognized acknowledgement button inside that overlay,
// never anything on the underlying page, so this can't fire a destructive
// action like "Turn on notifications".
const attachModalDismissWatcher = (client) => {
  const DISMISS_BUTTON_LABELS = ['Continue', 'Got it', 'OK', 'Ok', 'Not now', 'Maybe later', 'Skip', 'Done'];
  (async () => {
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline && !client.pupPage) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (!client.pupPage) return;
    try {
      await client.pupPage.evaluate((dismissLabels) => {
        if (window.__wawatModalWatcherInstalled) return;
        window.__wawatModalWatcherInstalled = true;

        const tryDismiss = () => {
          document.querySelectorAll('[role="dialog"]').forEach((dialog) => {
            const closeBtn = dialog.querySelector('button[aria-label="Close"], button[aria-label="close"]');
            if (closeBtn) {
              closeBtn.click();
              return;
            }
            const buttons = Array.from(dialog.querySelectorAll('button'));
            const target = buttons.find((btn) => dismissLabels.includes((btn.textContent || '').trim()));
            if (target) target.click();
          });
        };

        tryDismiss();
        setInterval(tryDismiss, 1500);
      }, DISMISS_BUTTON_LABELS);
    } catch (err) {
      // Page may have navigated or closed mid-check; safe to ignore.
    }
  })();
};

// WORKAROUND: whatsapp-web.js occasionally never fires 'ready' after
// 'authenticated' on reconnect. Both events are emitted from the same
// internal handler, which is wired up to run again on a future
// `change:hasSynced` socket event -- but if the socket had already finished
// syncing by the time that listener was attached, the change event never
// fires again and the client hangs indefinitely in an authenticated-but-not-
// ready state. If the page shows syncing already finished, nudge it by
// re-invoking the same internal callback whatsapp-web.js would have called.
const attachReadyWatchdog = (client) => {
  let watchdogTimer = null;
  let attempts = 0;
  const maxAttempts = 4;
  const delayMs = 15000;

  const clearWatchdog = () => {
    if (watchdogTimer) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
  };

  const scheduleCheck = () => {
    clearWatchdog();
    watchdogTimer = setTimeout(async () => {
      watchdogTimer = null;
      if (!client.pupPage) return;
      attempts++;
      try {
        const canNudge = await client.pupPage.evaluate(() => {
          try {
            const Socket = window.require('WAWebSocketModel').Socket;
            return !!(Socket && Socket.hasSynced && typeof window.onAppStateHasSyncedEvent === 'function');
          } catch (err) {
            return false;
          }
        });
        if (canNudge) {
          console.warn('[WHATSAPP] "ready" has not fired though the session already finished syncing (known whatsapp-web.js reconnect race). Resuming manually.');
          await client.pupPage.evaluate(() => window.onAppStateHasSyncedEvent());
        }
      } catch (err) {
        // Page may be mid-navigation; ignore and retry on the next attempt.
      }
      if (attempts < maxAttempts) scheduleCheck();
    }, delayMs);
  };

  client.once('authenticated', scheduleCheck);
  client.once('ready', clearWatchdog);
  client.once('disconnected', clearWatchdog);
  client.once('auth_failure', clearWatchdog);
};

const oldInitialize = Client.prototype.initialize;
Client.prototype.initialize = function (...args) {
  attachModalDismissWatcher(this);
  attachReadyWatchdog(this);
  return oldInitialize.apply(this, args);
};

// Monkey-patch Client.prototype.sendMessage to inject the chat.msgs fix and link preview wait
const oldSendMessage = Client.prototype.sendMessage;
Client.prototype.sendMessage = async function(chatId, content, options = {}) {
  if (this.pupPage) {
    try {
      await this.pupPage.evaluate(() => {
        // Patch the channel message model so posting media (e.g. an image) to a
        // channel doesn't crash. WWebJS's internal sendMessage() unconditionally
        // calls msg.avParams() for any media sent to a newsletter/channel, but
        // that method is only defined for audio/video messages, so it throws
        // "msg.avParams is not a function" for images and other media types.
        try {
          const collections = window.require && window.require('WAWebCollections');
          const modelClass = collections && collections.Msg && collections.Msg.modelClass;
          if (modelClass && modelClass.prototype && typeof modelClass.prototype.avParams !== 'function') {
            modelClass.prototype.avParams = function () { return {}; };
          }
        } catch (err) {
          // best-effort compatibility shim; ignore if the internal module shape changed
        }

        if (window.WWebJS && window.WWebJS.sendMessage && !window.WWebJS.sendMessage._patched) {
          const oldWWebJSMessage = window.WWebJS.sendMessage;
          window.WWebJS.sendMessage = async function(chat, content, options) {
            if (chat && !chat.msgs) {
              chat.msgs = { add: () => {} };
            }
            
            // Automatically try link preview if not explicitly disabled
            const shouldTryPreview = options.linkPreview !== false;
            const validators = window.require && window.require('WALinkify');
            const linkPreviewModule = window.require && window.require('WAWebLinkPreviewChatAction');
            if (shouldTryPreview && validators && linkPreviewModule && typeof validators.findLink === 'function') {
              const link = validators.findLink(content);
              if (link) {
                let preview;
                // Try up to 3 times with a delay
                for (let i = 0; i < 3; i++) {
                  try {
                    preview = await linkPreviewModule.getLinkPreview(link);
                  } catch (previewErr) {
                    // Links that don't resolve to an HTML page (e.g. direct image URIs)
                    // make the preview generator throw. Skip the preview instead of
                    // failing the whole send.
                    preview = null;
                    break;
                  }
                  if (preview && preview.data) break;
                  await new Promise(resolve => setTimeout(resolve, 5000)); // Wait 5s between attempts
                }

                if (preview && preview.data) {
                  const previewData = preview.data;
                  previewData.preview = true;
                  previewData.subtype = 'url';
                  Object.assign(options, previewData);
                }
              }
            }
            delete options.linkPreview; // Remove the flag before passing to internal function

            return oldWWebJSMessage.apply(this, arguments);
          };
          window.WWebJS.sendMessage._patched = true;
        }
      });
    } catch (err) {
      console.warn(`[WHATSAPP] Link preview patch failed: ${err.message}`);
    }
  }
  return oldSendMessage.apply(this, arguments);
};
const qrcode = require('qrcode-terminal');
const settingsService = require('./settings.service');
const whatsappLaunchCoordinator = require('./whatsapp-launch-coordinator');
const whatsappSessionLogService = require('./whatsapp-session-log.service');
const db = require('../config/db');
const safeFetch = require('../utils/safe-fetch');
const aiService = require('../utils/ai.service');
const reportService = require('../utils/report.service');
const { normalizePhoneNumber } = require('../utils/validators');
const path = require('path');
const fs = require('fs');

class WhatsappService {
  constructor() {
    this.channelPostListeners = [];
    this.groupMessageListeners = [];
    this.client = null;
    this.qrCode = null;
    this.pairingCode = null;
    this.status = 'DISCONNECTED';
    this.isReady = false;
    this.me = null;
    this.initializingPromise = null;
  }

  getAuthConfig() {
    const clientId = 'appstack-wa-session';
    const dataPath = path.resolve(__dirname, '../../.wwebjs_auth');
    const sessionPath = path.join(dataPath, `session-${clientId}`);
    return { clientId, dataPath, sessionPath, sessionPrefix: `session-${clientId}` };
  }

  resetRuntimeState() {
    this.status = 'DISCONNECTED';
    this.isReady = false;
    this.qrCode = null;
    this.pairingCode = null;
    this.me = null;
  }

  async destroyClient() {
    if (!this.client) return;
    try {
      await this.client.destroy();
    } catch (err) {
      console.warn('[WHATSAPP] Error destroying client:', err.message);
    } finally {
      this.client = null;
    }
  }

  async logSessionEvent(eventType, status, details = null) {
    await whatsappSessionLogService.logRoot(eventType, status, details);
  }

  clearChromiumLockFiles(dataPath, sessionPrefix) {
    const lockFiles = ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'DevToolsActivePort'];
    let sessionDirs = [];

    try {
      sessionDirs = fs
        .readdirSync(dataPath, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name.startsWith(sessionPrefix))
        .map((entry) => path.join(dataPath, entry.name));
    } catch (err) {
      console.warn(`[WHATSAPP] Failed to enumerate auth sessions: ${err.message}`);
    }

    if (!sessionDirs.includes(path.join(dataPath, sessionPrefix))) {
      sessionDirs.push(path.join(dataPath, sessionPrefix));
    }

    for (const sessionPath of sessionDirs) {
      for (const fileName of lockFiles) {
        const filePath = path.join(sessionPath, fileName);
        try {
          fs.lstatSync(filePath);
          fs.rmSync(filePath, { force: true });
          console.log(`[WHATSAPP] Removed stale Chromium artifact: ${filePath}`);
        } catch (err) {
          if (err.code !== 'ENOENT') {
            console.warn(`[WHATSAPP] Failed to remove ${filePath}: ${err.message}`);
          }
        }
      }
    }
  }

  isChromiumProfileLockError(error) {
    const message = error?.message || '';
    return message.includes('profile appears to be in use') || message.includes('ProcessSingleton');
  }

  // whatsapp-web.js's own window.WWebJS.getChatModel() can throw a DataError from an
  // IndexedDB lookup while computing lastMessage (Msg.get() with a stale/mismatched key,
  // observed alongside WhatsApp's @lid identifier migration), which aborts getChats()/
  // getChatById() entirely since they build results via Promise.all. Patch it to fall
  // back to a manual rebuild (skipping just the failing lookup) instead of losing the chat.
  async patchGetChatModel() {
    if (!this.client?.pupPage) return;
    try {
      await this.client.pupPage.evaluate(() => {
        if (!window.WWebJS || typeof window.WWebJS.getChatModel !== 'function' || window.WWebJS.getChatModel._patched) return;

        const originalGetChatModel = window.WWebJS.getChatModel;
        window.WWebJS.getChatModel = async (chat, options = {}) => {
          try {
            return await originalGetChatModel(chat, options);
          } catch (err) {
            try {
              const model = chat.serialize();
              model.isGroup = false;
              model.isMuted = chat.mute?.expiration !== 0;
              if (options.isChannel) {
                model.isChannel = window.require('WAWebChatGetters').getIsNewsletter(chat);
              } else {
                model.formattedTitle = chat.formattedTitle;
              }

              if (chat.groupMetadata) {
                model.isGroup = true;
                try {
                  const chatWid = window.require('WAWebWidFactory').createWid(chat.id._serialized);
                  const groupMetadata = window.require('WAWebCollections').GroupMetadata || window.require('WAWebCollections').WAWebGroupMetadataCollection;
                  await groupMetadata.update(chatWid);
                  const { toPn } = window.require('WAWebLidMigrationUtils');
                  const serializedMetadata = chat.groupMetadata.serialize();
                  for (const p of serializedMetadata.participants || []) {
                    p.id = toPn(p.id) ?? p.id;
                  }
                  model.groupMetadata = serializedMetadata;
                  model.isReadOnly = chat.groupMetadata.announce;
                } catch (gmErr) {
                  // leave groupMetadata unset if this also fails
                }
              }

              if (chat.newsletterMetadata) {
                try {
                  const newsletterMetadata = window.require('WAWebCollections').NewsletterMetadataCollection || window.require('WAWebCollections').WAWebNewsletterMetadataCollection;
                  await newsletterMetadata.update(chat.id);
                  model.channelMetadata = chat.newsletterMetadata.serialize();
                  model.channelMetadata.createdAtTs = chat.newsletterMetadata.creationTime;
                } catch (nmErr) {
                  // leave channelMetadata unset if this also fails
                }
              }

              model.lastMessage = null;
              return model;
            } catch (fallbackErr) {
              return null;
            }
          }
        };
        window.WWebJS.getChatModel._patched = true;
      });
    } catch (err) {
      console.warn('[WHATSAPP] Failed to patch getChatModel:', err.message);
    }
  }

  getBrowserPath() {
    const paths = [
      '/usr/bin/chromium-browser',
      '/usr/bin/chromium',
      '/usr/bin/google-chrome',
      '/snap/bin/chromium'
    ];
    for (const p of paths) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  async reinitialize() {
    console.log('[WHATSAPP] Manual re-initialization requested...');
    try {
      await this.logSessionEvent('MANUAL_REINITIALIZE_REQUESTED', 'INITIALIZING');
      if (this.client) {
        console.log('[WHATSAPP] Destroying existing client...');
        await this.destroyClient();
      }
      this.resetRuntimeState();
      
      await settingsService.set('whatsapp_status', 'DISCONNECTED');
      await settingsService.set('whatsapp_qr', '');
      
      return await this.initialize();
    } catch (err) {
      console.error('[WHATSAPP] Re-initialization error:', err.message);
      throw err;
    }
  }

  async initialize(recoveryAttempted = false) {
    if (this.initializingPromise) return this.initializingPromise;
    if (this.client) return;

    this.initializingPromise = this._initialize(recoveryAttempted)
      .finally(() => {
        this.initializingPromise = null;
      });

    return this.initializingPromise;
  }

  async _initialize(recoveryAttempted = false) {
    if (this.client) return;

    this.qrCode = null;
    this.pairingCode = null;
    this.status = 'INITIALIZING';
    this.isReady = false;
    this.me = null;

    const executablePath = this.getBrowserPath();
    console.log('[WHATSAPP] Using browser:', executablePath || 'Default (Puppeteer bundled)');

    const { clientId, dataPath, sessionPath, sessionPrefix } = this.getAuthConfig();
    this.clearChromiumLockFiles(dataPath, sessionPrefix);
    await settingsService.set('whatsapp_status', 'INITIALIZING');
    await settingsService.set('whatsapp_qr', '');
    await settingsService.set('whatsapp_pairing_code', '');
    await this.logSessionEvent('INITIALIZE_STARTED', 'INITIALIZING', recoveryAttempted ? 'Retry after stale lock recovery' : 'Starting root admin WhatsApp session');

    this.client = new Client({
      authStrategy: new LocalAuth({
        clientId: clientId,
        dataPath: dataPath
      }),
      puppeteer: {
        executablePath: executablePath,
        headless: true,
        protocolTimeout: 0, // Disable timeout
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-accelerated-2d-canvas',
          '--no-first-run',
          '--disable-gpu',
          '--disable-software-rasterizer',
          '--disable-extensions'
        ]
      }
    });

    this.client.on('qr', async (qr) => {
      this.qrCode = qr;
      this.pairingCode = null;
      this.status = 'DISCONNECTED';
      this.isReady = false;
      console.log(`[WHATSAPP] QR RECEIVED (${new Date().toISOString()})`);
      qrcode.generate(qr, { small: true });
      await settingsService.set('whatsapp_qr', qr);
      await settingsService.set('whatsapp_status', 'DISCONNECTED');
      await this.logSessionEvent('QR_RECEIVED', 'AWAITING_SCAN');
    });

    this.client.on('ready', async () => {
      this.qrCode = null;
      this.pairingCode = null;
      this.status = 'CONNECTED';
      this.isReady = true;
      this.me = this.client.info;
      console.log('[WHATSAPP] Client is ready! Connected as:', this.me.pushname, '(', this.me.wid._serialized, ')');
      await settingsService.set('whatsapp_status', 'CONNECTED');
      await settingsService.set('whatsapp_qr', '');
      await settingsService.set('whatsapp_pairing_code', '');
      await this.logSessionEvent('READY', 'CONNECTED', this.me?.wid?._serialized || null);
      await this.patchGetChatModel();
    });

    this.client.on('pairing_code', (code) => {
      console.log('[WHATSAPP] PAIRING CODE RECEIVED:', code);
      this.pairingCode = code;
      this.qrCode = null;
      this.logSessionEvent('PAIRING_CODE_GENERATED', 'AWAITING_SCAN').catch(() => {});
    });

    this.client.on('authenticated', async () => {
      console.log('[WHATSAPP] Authenticated');
      this.status = 'AUTHENTICATED';
      this.qrCode = null; // Clear QR after authentication
      this.pairingCode = null;
      await settingsService.set('whatsapp_status', 'AUTHENTICATED');
      await settingsService.set('whatsapp_qr', ''); // Clear QR in DB
      await this.logSessionEvent('AUTHENTICATED', 'AUTHENTICATED');
    });

    this.client.on('auth_failure', async (msg) => {
      console.error('[WHATSAPP] Auth failure', msg);
      this.status = 'DISCONNECTED';
      this.isReady = false;
      this.me = null;
      await settingsService.set('whatsapp_status', 'DISCONNECTED');
      await this.logSessionEvent('AUTH_FAILURE', 'FAILED', msg || 'Authentication failed');
    });

    this.client.on('disconnected', async (reason) => {
      console.log('[WHATSAPP] Disconnected', reason);
      this.status = 'DISCONNECTED';
      this.isReady = false;
      this.me = null;
      await settingsService.set('whatsapp_status', 'DISCONNECTED');
      await this.logSessionEvent('DISCONNECTED', 'DISCONNECTED', reason || null);
    });

    // Includes our own posts, which matter for channels this account owns.
    this.client.on('message_create', (msg) => {
      const chatId = msg.id?.remote?._serialized || msg.id?.remote;
      if (typeof chatId === 'string' && chatId.endsWith('@newsletter')) {
        this.channelPostListeners.forEach((listener) => listener(chatId));
      } else if (typeof chatId === 'string' && chatId.endsWith('@g.us')) {
        this.groupMessageListeners.forEach((listener) => listener(chatId, msg._data));
      }
    });

    this.client.on('message', async (msg) => {
      // 1. Handle Commands (Admins Only)
      if (msg.body.startsWith('/')) {
        try {
          const [cmd, ...args] = msg.body.slice(1).split(' ');
          const sender = msg.author || msg.from;
          const userRes = await db.query(
            'SELECT u.id, array_agg(r.name) as roles FROM users u JOIN user_roles ur ON u.id = ur.user_id JOIN roles r ON ur.role_id = r.id WHERE u.phone_number = $1 GROUP BY u.id', 
            [sender.replace('@c.us', '')]
          );
          const isAdmin = userRes.rows[0]?.roles?.includes('Admin');

          if (isAdmin) {
            if (cmd === 'status') {
              const stats = await reportService.getSystemHeartbeat();
              return msg.reply(`✅ *System Status*\n\n🖥️ CPU: ${stats.cpu_usage}%\n🧠 MEM: ${stats.memory_usage}%\n📨 Msg (24h): ${stats.messages_sent_24h}\n⏳ Pending: ${stats.pending_approvals}`);
            }
            if (cmd === 'report' && args[0] === 'polls') {
              msg.reply('🔄 Generating latest poll report...');
              const polls = await db.query('SELECT id FROM polls WHERE status = \'OPEN\' ORDER BY created_at DESC LIMIT 1');
              if (polls.rows[0]) {
                const report = await reportService.generatePollReport(polls.rows[0].id);
                const media = await MessageMedia.fromUrl(report.url);
                return this.client.sendMessage(msg.from, media, { caption: '📊 Open Poll Detailed Report' });
              } else {
                return msg.reply('❌ No active polls found.');
              }
            }

            if (cmd === 'ai') {
              const sub = args[0];
              const val = args.slice(1).join(' ');

              if (sub === 'enable') {
                await settingsService.set('ai_enabled', 'true');
                return msg.reply('🤖 AI Assistant enabled.');
              }
              if (sub === 'disable') {
                await settingsService.set('ai_enabled', 'false');
                return msg.reply('🤖 AI Assistant disabled.');
              }
              if (sub === 'provider' && (val === 'gemini' || val === 'mistral')) {
                await settingsService.set('ai_provider', val);
                const model = val === 'mistral' ? 'mistral-tiny' : 'gemini-2.0-flash';
                await settingsService.set('ai_model', model);
                return msg.reply(`🤖 AI Provider set to ${val}. Model set to ${model}.`);
              }
            }
          }
        } catch (err) {
          console.error('[WHATSAPP] Command handling error:', err.message);
        }
      }

      // 2. Gatekeeper Logic (Handle Identity Packets)
      if (this.status === 'CONNECTED' || this.status === 'AUTHENTICATED') {
        try {
          const sender = msg.from;
          const pending = await db.query(
            "SELECT * FROM group_gatekeeper_logs WHERE participant_id = $1 AND status = 'PENDING' AND expires_at > CURRENT_TIMESTAMP", 
            [sender]
          );

          if (pending.rows.length > 0) {
            const otpService = require('./otp.service');
            const isValid = await otpService.verifyOtp(sender.replace('@c.us', ''), msg.body);
            if (isValid) {
              await db.query("UPDATE group_gatekeeper_logs SET status = 'VERIFIED' WHERE participant_id = $1", [sender]);
              return msg.reply('✅ *Identity Verified!*\n\nYour access has been secured and confirmed by our systems.');
            }
          }
        } catch (err) {
          console.error('[WHATSAPP] Gatekeeper verify error:', err.message);
        }
      }

      // 3. AI Assistant (Auto-Reply if enabled and not a command)
      if (!msg.from.includes('@g.us') && !msg.body.startsWith('/')) {
        const aiEnabled = await settingsService.get('ai_enabled');
        if (aiEnabled === 'true') {
          try {
            const senderPhone = msg.from.replace('@c.us', '');
            
            // 1. Skip Business Numbers
            const contact = await msg.getContact();
            if (contact.isBusiness) {
              console.log(`[WHATSAPP] AI Response skipped: ${senderPhone} is a Business account.`);
              return;
            }

            // 2. Check Blacklist
            const blacklisted = await db.query('SELECT * FROM chat_blacklist WHERE phone_number = $1', [senderPhone]);
            if (blacklisted.rows.length > 0) {
              console.log(`[WHATSAPP] AI Response skipped: ${senderPhone} is blacklisted.`);
              return;
            }

            const reply = await aiService.generateResponse(msg.body);
            if (reply) {
              await msg.reply(reply);
              
              // Log Interaction
              await db.query(
                'INSERT INTO ai_interaction_logs (phone_number, message, response) VALUES ($1, $2, $3)',
                [senderPhone, msg.body, reply]
              );

              // Check for Auto-Blacklist (5 messages in 30 seconds)
              const recentInteractions = await db.query(
                'SELECT COUNT(*) FROM ai_interaction_logs WHERE phone_number = $1 AND created_at > CURRENT_TIMESTAMP - INTERVAL \'30 seconds\'',
                [senderPhone]
              );

              if (parseInt(recentInteractions.rows[0].count) > 5) {
                await db.query(
                  'INSERT INTO chat_blacklist (phone_number, reason, is_auto_blacklisted) VALUES ($1, $2, $3) ON CONFLICT (phone_number) DO NOTHING',
                  [senderPhone, 'Rate limit exceeded: > 5 messages in 30s', true]
                );
                console.log(`[WHATSAPP] Auto-blacklisted ${senderPhone} due to rate limiting.`);
                await this.client.sendMessage(msg.from, '⚠️ *System Notice*\n\nYour interaction rate has exceeded our safety threshold. AI responses have been suspended for this number.');
              }
              return;
            }
          } catch (err) {
            console.error('[WHATSAPP] AI Response error:', err.message);
          }
        }
      }
    });
this.client.on('group_join', async (notification) => {
  // 4. Welcome Message (New Members)
  try {
    const globalEnabled = await settingsService.get('group_greeting_enabled') === 'true';
    const groupRes = await db.query('SELECT greetings_enabled FROM groups WHERE wa_jid = $1', [notification.chatId]);

    let sendGreeting = globalEnabled;
    if (groupRes.rows.length > 0) {
      const groupSetting = groupRes.rows[0].greetings_enabled;
      if (groupSetting !== null) {
        sendGreeting = groupSetting;
      }
    }

    if (!sendGreeting) return;

    const siteName = await settingsService.get('site_name') || 'Portal';
    let frontendUrl = await settingsService.get('website_domain') || 'localhost:3085';
    if (!frontendUrl.startsWith('http')) {
      frontendUrl = `https://${frontendUrl}`;
    }

    for (const participantId of notification.recipientIds) {
      try {
        // Skip if bot itself
        if (participantId === this.client.info.wid._serialized) continue;

        const welcomeMsg = `👋 *Welcome to the group!*\n\nThis is a secure community managed by *${siteName}*.\n\nWe are glad to have you here. If you wish to participate in our digital identity portal and polls, please visit us at:\n🔗 *${frontendUrl}*\n\nEnjoy your stay!`;

        await this.client.sendMessage(participantId, welcomeMsg);

        // We still log the join but without restrictive expiration/kick logic
        const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000); // 1 year fallback
        await db.query(
          'INSERT INTO group_gatekeeper_logs (group_jid, participant_id, status, expires_at) VALUES ($1, $2, $3, $4)',
          [notification.chatId, participantId, 'JOINED', expiresAt]
        );
      } catch (err) {
        console.error(`[WHATSAPP] Error greeting participant ${participantId}:`, err.message);
      }
    }
  } catch (err) {
    console.error('[WHATSAPP] Welcome message error:', err.message);
  }
});
    this.client.on('vote_update', async (vote) => {
      try {
        // Log votes for WhatsApp Polls if needed
        console.log(`[WHATSAPP] Poll vote received: ${vote.parentMessage.to} -> ${vote.selectedOptions[0]?.name}`);
        
        // Track votes in system if the poll matches an ID
        const pollIdMatch = vote.parentMessage.body.match(/ID: (\d+)/);
        if (pollIdMatch) {
          const pollId = pollIdMatch[1];
          const phoneNumber = vote.voter.replace('@c.us', '');
          const option = vote.selectedOptions[0]?.name;
          
          // Simple poll tracking for WhatsApp-native polls
          await db.query(
            'INSERT INTO poll_votes (poll_id, phone_number, option_selected) VALUES ($1, $2, $3) ON CONFLICT (poll_id, phone_number) DO UPDATE SET option_selected = EXCLUDED.option_selected',
            [pollId, phoneNumber, option]
          );
        }
      } catch (err) {
        console.error('[WHATSAPP] Poll vote tracking error:', err.message);
      }
    });

    try {
      await whatsappLaunchCoordinator.run(() => this.client.initialize());
    } catch (err) {
      console.error('[WHATSAPP] Initialization error:', err.message);
      await this.destroyClient();
      this.resetRuntimeState();
      await this.logSessionEvent('INITIALIZE_FAILED', 'FAILED', err.message);

      if (!recoveryAttempted && this.isChromiumProfileLockError(err)) {
        console.warn('[WHATSAPP] Detected stale Chromium profile lock. Clearing lock files and retrying initialization once.');
        this.clearChromiumLockFiles(dataPath, sessionPrefix);
        return this._initialize(true);
      }

      this.status = 'DISCONNECTED';
    }
  }

  async getStatus() {
    let currentQr = this.qrCode;
    
    // If memory QR is missing but we're in a state that should have one, check DB
    if (!currentQr && (this.status === 'DISCONNECTED' || this.status === 'INITIALIZING')) {
      currentQr = await settingsService.get('whatsapp_qr', true);
    }

    return {
      status: this.status,
      ready: this.isReady,
      qr: currentQr,
      pairingCode: this.pairingCode,
      me: this.me
    };
  }

  // client.initialize() resolves once the page is injected, well before the
  // 'ready' event fires (WA still has to sync chat state). Callers that check
  // isReady immediately after initialize() would see a false negative during
  // that window, so give it a bounded wait instead of failing outright.
  async waitUntilReady(timeoutMs = 15000, pollIntervalMs = 250) {
    if (this.isReady) return true;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      if (this.isReady) return true;
    }
    return this.isReady;
  }

  async getSessionLogs(limit = 50) {
    return whatsappSessionLogService.listRoot(limit);
  }

  async requestPairingCode(phoneNumber) {
    if (!this.client) throw new Error('WhatsApp client not initialized');
    try {
      // Clean number: must be in international format without + or spaces
      const cleanNumber = phoneNumber.replace(/\D/g, '');
      const code = await this.client.requestPairingCode(cleanNumber);
      this.pairingCode = code;
      this.qrCode = null; // Clear QR as we are using pairing code
      await this.logSessionEvent('PAIRING_CODE_REQUESTED', 'AWAITING_SCAN', cleanNumber);
      return code;
    } catch (err) {
      console.error('[WHATSAPP] Pairing code error:', err.message);
      await this.logSessionEvent('PAIRING_CODE_FAILED', 'FAILED', err.message);
      throw err;
    }
  }

  // Lists just the group/channel chat IDs directly from WhatsApp Web's raw collections,
  // without building full chat models. Keeps this cheap regardless of how many 1:1 chats
  // an account has (accounts with hundreds of personal chats made the old approach of
  // building+serializing every chat via client.getChats() unreliable and unnecessary,
  // since only groups/channels are ever shown here).
  async getGroupAndChannelEntries() {
    if (!this.client?.pupPage) return [];
    try {
      return await this.client.pupPage.evaluate(async () => {
        const collections = window.require('WAWebCollections');
        const entries = [];

        const allChats = collections.Chat?.getModelsArray() || [];
        for (const chat of allChats) {
          if (chat.groupMetadata) {
            entries.push({ id: chat.id?._serialized, isChannel: false });
          }
        }

        const newsletterStore = collections.WAWebNewsletterCollection || collections.NewsletterCollection;
        const channelModels = (newsletterStore && typeof newsletterStore.getModelsArray === 'function')
          ? newsletterStore.getModelsArray()
          : [];
        for (const channel of channelModels) {
          entries.push({ id: channel.id?._serialized, isChannel: true });
        }

        return entries.filter((entry) => !!entry.id);
      });
    } catch (err) {
      console.warn('[WHATSAPP] Failed to list group/channel entries:', err.message);
      return [];
    }
  }

  // Every channel the account follows, regardless of role (getChats() only
  // returns the ones it administers).
  async getSubscribedChannels() {
    if (!this.isReady || !this.client?.pupPage) throw new Error('WhatsApp client not ready');
    return listSubscribedChannels(this.client.pupPage);
  }

  // Listeners live on the service, so they survive client re-initialization.
  onChannelPost(listener) {
    this.channelPostListeners.push(listener);
  }

  async getChannelMessages(channelId, options) {
    if (!this.isReady || !this.client?.pupPage) throw new Error('WhatsApp client not ready');
    return fetchChannelMessages(this.client.pupPage, channelId, options);
  }

  onGroupMessage(listener) {
    this.groupMessageListeners.push(listener);
  }

  async getGroupMessages(groupId, options) {
    if (!this.isReady || !this.client?.pupPage) throw new Error('WhatsApp client not ready');
    return fetchGroupMessages(this.client.pupPage, groupId, options);
  }

  async getChats() {
    if (!this.isReady) throw new Error('WhatsApp client not ready');
    try {
      const entries = await this.getGroupAndChannelEntries();

      const managedGroupsRes = await db.query('SELECT wa_jid, greetings_enabled FROM groups WHERE wa_jid IS NOT NULL');
      const groupSettingsMap = {};
      managedGroupsRes.rows.forEach(row => {
        groupSettingsMap[row.wa_jid] = row.greetings_enabled;
      });

      const mappedResults = await Promise.all(entries.map(async (entry) => {
        let activeChat;
        try {
          activeChat = await this.client.getChatById(entry.id);
        } catch (e) {
          console.warn(`[WHATSAPP] Could not load chat ${entry.id}:`, e.message);
          return null;
        }
        if (!activeChat) return null;

        const idStr = entry.id;
        const isGroup = !entry.isChannel;
        const isNewsletter = entry.isChannel;

        let isAdmin = false;

        if (isGroup) {
          try {
            const meId = this.me?.wid?._serialized || this.me?.id?._serialized || this.client.info?.wid?._serialized;
            const meUser = meId ? meId.split('@')[0] : '';
            const participants = activeChat.groupMetadata?.participants || [];
            const meParticipant = participants.find(p => {
              const pId = p.id?._serialized || (typeof p.id === 'string' ? p.id : '');
              return pId === meId || (meUser && pId.split('@')[0] === meUser);
            });
            isAdmin = !!(meParticipant?.isAdmin || meParticipant?.isSuperAdmin);
          } catch (e) {
            console.warn(`[WHATSAPP] Could not determine admin status for group ${idStr}:`, e.message);
            isAdmin = false;
          }
        } else if (isNewsletter) {
          const membershipType = await this.getNewsletterMembershipType(idStr);
          isAdmin = isManagedNewsletterRole(membershipType);
        }

        // Only return groups and channels where the bot is an admin/owner
        if (!isAdmin) return null;

        let iconUrl = null;
        try {
          if (typeof activeChat.getContact === 'function') {
            const contact = await activeChat.getContact();
            iconUrl = await contact.getProfilePicUrl();
          }
        } catch (e) {}

        return {
          id: activeChat.id,
          name: activeChat.name || 'Unknown',
          isGroup: isGroup,
          isNewsletter: isNewsletter,
          unreadCount: activeChat.unreadCount || 0,
          timestamp: activeChat.timestamp || 0,
          iconUrl: iconUrl,
          isAdmin: isAdmin,
          greetingsEnabled: isGroup ? (groupSettingsMap[idStr] !== undefined ? groupSettingsMap[idStr] : null) : null
        };
      }));

      return mappedResults.filter(Boolean);
    } catch (err) {
      console.error('[WHATSAPP] Get managed chats error:', err.message);
      throw err;
    }
  }

  // Fetches the live membershipType ('owner'/'admin'/etc.) for a channel directly from
  // WhatsApp Web's newsletter metadata store, since Channel.channelMetadata (as attached
  // by client.getChannels()) does not reliably carry this through serialization.
  async getNewsletterMembershipType(channelId) {
    if (!this.client?.pupPage) return null;
    try {
      return await this.client.pupPage.evaluate(async (chId) => {
        try {
          const chat = await window.WWebJS.getChat(chId, { getAsModel: false });
          if (!chat || !chat.newsletterMetadata) return null;

          const collections = window.require('WAWebCollections');
          const metadataStore = collections?.NewsletterMetadataCollection || collections?.WAWebNewsletterMetadataCollection;
          if (metadataStore && typeof metadataStore.update === 'function') {
            await metadataStore.update(chat.id);
          }

          return chat.newsletterMetadata.membershipType || null;
        } catch (e) {
          return null;
        }
      }, channelId);
    } catch (err) {
      console.warn(`[WHATSAPP] Failed to fetch membership type for ${channelId}:`, err.message);
      return null;
    }
  }

  async getContacts() {
    if (!this.isReady) throw new Error('WhatsApp client not ready');
    try {
      const contacts = await this.client.getContacts();
      return contacts.filter(c => c.isMyContact && !c.isGroup).map(c => ({
        id: c.id._serialized,
        name: c.name || c.pushname || c.number,
        number: c.number
      }));
    } catch (err) {
      console.error('[WHATSAPP] Get contacts error:', err.message);
      throw err;
    }
  }

  async createGroup(name, participants) {
    if (!this.isReady) throw new Error('WhatsApp client not ready');
    try {
      const pJids = participants.map(p => p.includes('@c.us') ? p : `${p.replace(/\D/g, '')}@c.us`);
      // title is the parameter name in some versions, name in others, using 'name' as title.
      const result = await this.client.createGroup(name, pJids);
      console.log('[WHATSAPP] Group created:', result.gid?._serialized || result.gid);
      return result;
    } catch (err) {
      console.error('[WHATSAPP] Create group error:', err.message);
      throw err;
    }
  }

  async createChannel(name, description) {
    if (!this.isReady) throw new Error('WhatsApp client not ready');
    try {
      // whatsapp-web.js uses createChannel for Newsletters
      if (typeof this.client.createChannel !== 'function') {
        throw new Error('Channel creation not supported in this version of the library');
      }
      const result = await this.client.createChannel(name, { description });
      console.log('[WHATSAPP] Channel created:', result.nid?._serialized || result.nid || result.id);
      return result;
    } catch (err) {
      console.error('[WHATSAPP] Create channel error:', err.message);
      throw err;
    }
  }

  async deleteGroup(groupId) {
    if (!this.isReady) throw new Error('WhatsApp client not ready');
    try {
      const chat = await this.client.getChatById(groupId);
      if (chat.isGroup) {
        await chat.leave();
        await chat.delete();
      }
    } catch (err) {
      console.error('[WHATSAPP] Delete group error:', err.message);
      throw err;
    }
  }

  async deleteChannel(channelId) {
    if (!this.isReady) throw new Error('WhatsApp client not ready');
    try {
      const chat = await this.client.getChatById(channelId);
      await chat.delete();
    } catch (err) {
      console.error('[WHATSAPP] Delete channel error:', err.message);
      throw err;
    }
  }

  async getGroupMetadata(groupId) {
    if (!this.isReady) throw new Error('WhatsApp client not ready');
    try {
      const chat = await this.client.getChatById(groupId);
      if (!chat.isGroup) throw new Error('Not a group');
      
      const metadata = chat.groupMetadata;
      
      // Enrich participants with contact details
      const enrichedParticipants = await Promise.all(metadata.participants.map(async p => {
        try {
          const contact = await this.client.getContactById(p.id._serialized);
          return {
            ...p,
            name: contact.name || contact.pushname || contact.number,
            pushname: contact.pushname,
            phoneNumber: contact.number,
            profilePic: await contact.getProfilePicUrl().catch(() => null)
          };
        } catch (e) {
          return {
            ...p,
            name: p.id.user,
            phoneNumber: p.id.user
          };
        }
      }));

      return {
        ...metadata,
        participants: enrichedParticipants
      };
    } catch (err) {
      console.error('[WHATSAPP] Get metadata error:', err.message);
      throw err;
    }
  }

  async getJoinRequests(groupId) {
    if (!this.isReady) throw new Error('WhatsApp client not ready');
    try {
      const chat = await this.client.getChatById(groupId);
      if (chat.getGroupMembershipRequests) {
        return await chat.getGroupMembershipRequests();
      }
      return [];
    } catch (err) {
      console.error('[WHATSAPP] Get join requests error:', err.message);
      throw err;
    }
  }

  async promoteAdmin(chatId, participantId) {
    const chat = await this.client.getChatById(chatId);
    return await chat.promoteParticipants([participantId]);
  }

  async demoteAdmin(chatId, participantId) {
    const chat = await this.client.getChatById(chatId);
    return await chat.demoteParticipants([participantId]);
  }

  async removeParticipant(chatId, participantId) {
    const chat = await this.client.getChatById(chatId);
    return await chat.removeParticipants([participantId]);
  }

  async addParticipant(chatId, participantId) {
    const chat = await this.client.getChatById(chatId);
    return await chat.addParticipants([participantId]);
  }

  async approveJoinRequest(chatId, participantId) {
    const chat = await this.client.getChatById(chatId);
    return await chat.approveGroupMembershipRequests({ requesterIds: [participantId] });
  }

  async rejectJoinRequest(chatId, participantId) {
    const chat = await this.client.getChatById(chatId);
    return await chat.rejectGroupMembershipRequests({ requesterIds: [participantId] });
  }

  async sendMessage(number, message, mediaOptions = null, options = {}) {
    if (!this.isReady && !(await this.waitUntilReady())) throw new Error('WhatsApp client not ready');

    let formattedMessage = message;

    if (!options.raw) {
      // Fetch dynamic Site Name from settings
      const siteName = await settingsService.get('site_name') || 'Identity Portal';
      // Generate professional message template
      formattedMessage = `🏛️ *${siteName.toUpperCase()}*\n\n${message}\n\n_System generated notification_`;
    }

    let finalJid = typeof number === 'object' ? (number._serialized || number.id?._serialized) : number.toString();
    
    if (!finalJid.includes('@')) {
      if (options.type === 'group') {
        finalJid = `${finalJid}@g.us`;
      } else if (options.type === 'channel' || options.type === 'newsletter') {
        finalJid = `${finalJid}@newsletter`;
      } else {
        const cleanNumber = normalizePhoneNumber(finalJid);
        finalJid = `${cleanNumber}@c.us`;
      }
    }

    // WORKAROUND: Disabling sendSeen for newsletters to avoid 'getLastMsgKeyForAction' error (WWebJS Issue #5788)
    const isNewsletter = finalJid.endsWith('@newsletter');
    const sendOptions = { ...options };
    
    // Remove custom internal options before passing to WWebJS client
    const userId = options.userId || null;
    const apiKeyName = options.apiKeyName || null;
    delete sendOptions.type;
    delete sendOptions.raw;
    delete sendOptions.userId;
    delete sendOptions.apiKeyName;

    if (isNewsletter) {
      sendOptions.sendSeen = false;
    }

    console.log(`[WHATSAPP] Sending message to: ${finalJid}`);
    try {
      let result;
      if (mediaOptions && mediaOptions.url) {
        // SSRF VALIDATION
        const isUrlSafe = await safeFetch.isUrlSafe(mediaOptions.url);
        if (!isUrlSafe) throw new Error('Security Error: Potential SSRF attempt blocked.');

        const media = await MessageMedia.fromUrl(mediaOptions.url, {
          unsafeMime: true,
          reqOptions: { agent: safeFetch.agent }
        });
        result = await this.client.sendMessage(finalJid, media, { 
          caption: formattedMessage, 
          sendMediaAsDocument: mediaOptions.type === 'document',
          ...sendOptions
        });
      } else {
        result = await this.client.sendMessage(finalJid, formattedMessage, sendOptions);
      }
      // WORKAROUND: whatsapp-web.js resolves sendMessage() with undefined (instead of
      // throwing) when it can't serialize the sent message back into a Message model
      // (e.g. first message to a chat with no prior history) even though the message
      // was actually delivered. Synthesize an id rather than letting callers crash on `.id`.
      if (!result) {
        console.warn(`[WHATSAPP] sendMessage to ${finalJid} resolved with no result; message was likely sent but the response could not be parsed.`);
        result = { id: { _serialized: `sent-ack-${Date.now()}` } };
      }
      await this.logMessage({ userId, apiKeyName, phoneNumber: finalJid, message: formattedMessage, status: 'SUCCESS' });
      return result;
    } catch (err) {
      // WORKAROUND: If sending to a newsletter fails with 'description' property error, 
      // it usually means the message was sent but the library crashed while parsing the response.
      if (isNewsletter && err.message.includes("reading 'description'")) {
        console.warn(`[WHATSAPP] Newsletter transmission successful, but library response parsing failed: ${err.message}`);
        const mockResult = { id: { _serialized: `newsletter-ack-${Date.now()}` } };
        await this.logMessage({ userId, apiKeyName, phoneNumber: finalJid, message: formattedMessage, status: 'SUCCESS' });
        return mockResult;
      }

      console.error(`[WHATSAPP] Failed to send to ${finalJid}:`, err.message);
      await this.logMessage({ userId, apiKeyName, phoneNumber: finalJid, message: formattedMessage, status: 'FAILED', errorMessage: err.message });
      throw err;
    }
  }

  async sendPoll(chatId, question, options, allowMultiple = false, extraOptions = {}) {
    if (!this.isReady) throw new Error('WhatsApp client not ready');
    const userId = extraOptions.userId || null;
    const apiKeyName = extraOptions.apiKeyName || null;
    try {
      const result = await this.client.sendMessage(chatId, new Poll(question, options, { allowMultipleAnswers: allowMultiple }));
      
      // Save poll tracking
      const pollId = result.id?._serialized || result.id;
      const currentOptions = {};
      options.forEach(o => currentOptions[o] = 0);
      
      await db.query(
        'INSERT INTO whatsapp_polls (poll_id, question, options, target_jid) VALUES ($1, $2, $3, $4) ON CONFLICT (poll_id) DO UPDATE SET options = EXCLUDED.options',
        [pollId, question, JSON.stringify(currentOptions), chatId]
      );
      
      await this.logMessage({ userId, apiKeyName, phoneNumber: chatId, message: `POLL: ${question}`, status: 'SUCCESS' });
      return result;
    } catch (err) {
      console.error('[WHATSAPP] Send poll error:', err.message);
      await this.logMessage({ userId, apiKeyName, phoneNumber: chatId, message: `POLL: ${question}`, status: 'FAILED', errorMessage: err.message });
      throw err;
    }
  }

  async logout() {
    if (!this.client) {
      this.resetRuntimeState();
      await settingsService.set('whatsapp_status', 'DISCONNECTED');
      await settingsService.set('whatsapp_qr', '');
      await settingsService.set('whatsapp_pairing_code', '');
      await this.logSessionEvent('LOGOUT', 'DISCONNECTED', 'No active client');
      return;
    }
    try {
      await this.client.logout();
      await this.destroyClient();
      this.resetRuntimeState();
      await settingsService.set('whatsapp_status', 'DISCONNECTED');
      await settingsService.set('whatsapp_qr', '');
      await settingsService.set('whatsapp_pairing_code', '');
      await this.logSessionEvent('LOGOUT', 'DISCONNECTED');
    } catch (err) {
      console.error('[WHATSAPP] Logout error:', err.message);
      await this.logSessionEvent('LOGOUT_FAILED', 'FAILED', err.message);
      throw err;
    }
  }

  async logMessage({ userId, apiKeyName, phoneNumber, message, status, errorMessage }) {
    try {
      await db.query(
        'INSERT INTO message_history (user_id, phone_number, api_key_name, message, status, error_message) VALUES ($1, $2, $3, $4, $5, $6)',
        [userId || null, phoneNumber, apiKeyName || null, message, status, errorMessage || null]
      );
    } catch (err) {}
  }

  async isParticipantInGroup(groupJid, phoneNumber) {
    if (!this.isReady) return false;
    try {
      const chat = await this.client.getChatById(groupJid);
      if (!chat.isGroup) return false;
      
      const normalizedInput = normalizePhoneNumber(phoneNumber);
      console.log(`[WHATSAPP] Checking membership for ${phoneNumber} (normalized: ${normalizedInput}) in group ${chat.name} (${groupJid})`);
      
      for (const participant of chat.groupMetadata.participants) {
        const pNum = normalizePhoneNumber(participant.id.user);
        if (pNum === normalizedInput) {
          console.log(`[WHATSAPP] Match found: ${participant.id._serialized}`);
          return true;
        }
      }
      
      console.log(`[WHATSAPP] No match found. Participants checked: ${chat.groupMetadata?.participants?.length || 0}`);
      return false;
    } catch (err) {
      console.error('[WHATSAPP] Membership check error:', err.message);
      return false;
    }
  }
}

module.exports = new WhatsappService();
