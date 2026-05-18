const logger = require('../logger');

const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS = 20;

const counts = new Map();

setInterval(() => {
  counts.clear();
}, WINDOW_MS);

function rateLimiter(req, res, next) {
  const phone = req.body?.data?.key?.remoteJid?.replace(/\D/g, '') ||
    req.body?.key?.remoteJid?.replace(/\D/g, '') ||
    req.ip;

  const now = Date.now();
  const entry = counts.get(phone) || { count: 0, resetAt: now + WINDOW_MS };

  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + WINDOW_MS;
  }

  entry.count++;

  if (entry.count > MAX_REQUESTS) {
    logger.warn('Rate limit exceeded', { phone });
    return res.status(429).json({
      status: 'error',
      message: 'Muitas requisições. Tente novamente mais tarde.',
    });
  }

  counts.set(phone, entry);
  next();
}

module.exports = rateLimiter;
