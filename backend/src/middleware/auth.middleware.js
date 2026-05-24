const jwt = require('jsonwebtoken');
const settingsService = require('../services/settings.service');
const userApiKeyService = require('../services/user-api-key.service');

const applyAuthResponseHeaders = (res, user = {}, authType) => {
  res.setHeader('x-wawat-auth-type', authType);
  res.setHeader('x-wawat-auth-user-id', user.id ?? '');
  res.setHeader('x-wawat-auth-email', user.email ?? '');
  res.setHeader('x-wawat-auth-roles', Array.isArray(user.roles) ? user.roles.join(',') : '');
  res.setHeader('x-wawat-auth-api-key-name', user.apiKeyName ?? '');
  res.setHeader('x-wawat-auth-api-key-id', user.apiKeyId ?? '');
};

/**
 * Middleware to check for required permissions/roles.
 * @param {string[]} requiredRoles - Array of roles allowed to access the route.
 */
const checkRole = (requiredRoles) => {
  return (requiredRoles.includes('MessagingOnly') && !requiredRoles.includes('Admin')) 
    ? (req, res, next) => {
        const userRoles = req.auth?.payload?.roles || req.user?.roles || [];
        // Admin also has MessagingOnly permissions
        const hasRole = requiredRoles.some((role) => userRoles.includes(role)) || userRoles.includes('Admin');
        if (!hasRole) return res.status(403).json({ error: 'Forbidden', message: 'Missing permissions.' });
        next();
      }
    : (req, res, next) => {
        const userRoles = req.auth?.payload?.roles || req.user?.roles || [];
        const hasRole = requiredRoles.some((role) => userRoles.includes(role));
        if (!hasRole) return res.status(403).json({ error: 'Forbidden', message: 'Missing permissions.' });
        next();
      };
};

/**
 * Unified Authentication Middleware
 * Handles local JWT verification and simple auth fallback.
 */
const authenticate = async (req, res, next) => {
  const adminSecret = process.env.SIMPLE_AUTH_PASSWORD;
  const providedSecret = req.headers['x-simple-auth'];
  const providedApiKey = req.headers['x-api-key'];

  // 1. Simple Auth (Development Only)
  if (process.env.NODE_ENV !== 'production' && providedSecret && providedSecret === adminSecret) {
    req.user = { id: 0, email: 'admin@simpleauth.local', roles: ['Admin'] };
    req.auth = { payload: { sub: 0, email: 'admin@simpleauth.local', roles: ['Admin'] } };
    applyAuthResponseHeaders(res, req.user, 'simple-auth');
    return next();
  }

  // 2. API Key Auth
  if (providedApiKey) {
    const configuredApiKey = await settingsService.get('api_key');
    if (configuredApiKey && providedApiKey === configuredApiKey) {
      req.user = { id: 0, email: 'api-user@system.local', roles: ['Admin'], apiKeyName: 'Full Access API Key' };
      req.auth = { payload: { sub: 0, email: 'api-user@system.local', roles: ['Admin'], apiKeyName: 'Full Access API Key' } };
      applyAuthResponseHeaders(res, req.user, 'api-key');
      return next();
    }

    const userMessagingApiKey = await userApiKeyService.findByApiKey(providedApiKey);
    if (userMessagingApiKey) {
      req.user = {
        id: userMessagingApiKey.user_id,
        email: userMessagingApiKey.email,
        roles: ['User', 'MessagingOnly'],
        apiKeyId: userMessagingApiKey.id,
        apiKeyName: userMessagingApiKey.name,
        whatsappSessionUserId: userMessagingApiKey.user_id
      };
      req.auth = {
        payload: {
          sub: userMessagingApiKey.user_id,
          email: userMessagingApiKey.email,
          roles: ['User', 'MessagingOnly'],
          apiKeyId: userMessagingApiKey.id,
          apiKeyName: userMessagingApiKey.name,
          whatsappSessionUserId: userMessagingApiKey.user_id
        }
      };
      applyAuthResponseHeaders(res, req.user, 'user-messaging-api-key');
      return next();
    }

    // 2.1 Named Messaging-Only API Key Auth
    const namedMessagingApiKey = await settingsService.findMessagingApiKey(providedApiKey);
    if (namedMessagingApiKey) {
      const safeName = namedMessagingApiKey.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'messaging-api';

      req.user = {
        id: 0,
        email: `${safeName}@messaging-api.local`,
        roles: ['MessagingOnly'],
        apiKeyId: namedMessagingApiKey.id,
        apiKeyName: namedMessagingApiKey.name
      };
      req.auth = {
        payload: {
          sub: 0,
          email: `${safeName}@messaging-api.local`,
          roles: ['MessagingOnly'],
          apiKeyId: namedMessagingApiKey.id,
          apiKeyName: namedMessagingApiKey.name
        }
      };
      applyAuthResponseHeaders(res, req.user, 'named-messaging-api-key');
      return next();
    }

    // 2.2 Legacy single Messaging-Only API Key Auth
    const configuredMessagingKey = await settingsService.get('messaging_api_key');
    if (configuredMessagingKey && providedApiKey === configuredMessagingKey) {
      req.user = { id: 0, email: 'messaging-api@system.local', roles: ['MessagingOnly'], apiKeyName: 'Legacy messaging_api_key' };
      req.auth = { payload: { sub: 0, email: 'messaging-api@system.local', roles: ['MessagingOnly'], apiKeyName: 'Legacy messaging_api_key' } };
      applyAuthResponseHeaders(res, req.user, 'legacy-messaging-api-key');
      return next();
    }

    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid API Key' });
  }
// 3. JWT Auth
const authHeader = req.headers['authorization'];
const cookieToken = req.cookies?.token;

if (!authHeader && !cookieToken) {
  return res.status(401).json({ error: 'Unauthorized', message: 'Authentication required' });
}

const token = cookieToken || authHeader.split(' ')[1];
try {
    const jwtSecret = await settingsService.get('jwt_secret');
    if (!jwtSecret) {
      console.error('[AUTH] CRITICAL: JWT_SECRET not configured.');
      return res.status(500).json({ error: 'Internal Server Error', message: 'Auth security failure' });
    }
    const decoded = jwt.verify(token, jwtSecret);
    
    console.log('[AUTH] Token verified for:', decoded.email);
    
    req.user = { id: decoded.sub, email: decoded.email, roles: decoded.roles };
    req.auth = { payload: decoded };
    applyAuthResponseHeaders(res, req.user, 'jwt');
    return next();
  } catch (err) {
    console.error('[AUTH] Token verification failed:', err.message);
    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid or expired token' });
  }
};

module.exports = {
  checkRole,
  authenticate
};
