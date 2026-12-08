// Validation and retry rules shared by the channel and group webhooks.
const crypto = require('crypto');

const MAX_BACKOFF_SECONDS = 3600;

class ValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const backoffSeconds = (failures) => Math.min(30 * 2 ** (failures - 1), MAX_BACKOFF_SECONDS);

const newSecret = () => `whsec_${crypto.randomBytes(24).toString('hex')}`;

const validateUrl = async (url, isUrlSafe) => {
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

const parseSessionUserId = (value) => {
  if (value === undefined || value === null || value === '') return null;
  if (!/^[1-9]\d{0,8}$/.test(String(value))) throw new ValidationError('userId must be a positive integer');
  return Number(value);
};

module.exports = {
  ValidationError,
  backoffSeconds,
  newSecret,
  validateUrl,
  validateAuthorization,
  validateBoolean,
  parseSessionUserId
};
