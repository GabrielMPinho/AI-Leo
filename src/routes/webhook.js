const { Router } = require('express');
const logger = require('../logger');
const { handleIncomingMessage } = require('../flow/handler');

const router = Router();

function extractMessages(body) {
  const messages = [];

  if (!body) return messages;

  if (Array.isArray(body)) {
    for (const event of body) {
      const inner = extractMessages(event);
      messages.push(...inner);
    }
    return messages;
  }

  if (body.data?.messages && Array.isArray(body.data.messages)) {
    messages.push(...body.data.messages);
  }

  if (body.messages && Array.isArray(body.messages)) {
    messages.push(...body.messages);
  }

  if (body.message && !body.messages) {
    messages.push(body);
  }

  if (body.data?.key) {
    messages.push(body.data);
  }

  return messages;
}

function extractPhoneAndText(msg) {
  if (msg.fromMe || msg.key?.fromMe) {
    return null;
  }

  const remoteJid = msg.key?.remoteJid || msg.from || '';
  const phoneNumber = remoteJid.replace(/\D/g, '').replace(/^55/, '');

  let text = msg.message?.conversation || '';
  text = text || msg.message?.extendedTextMessage?.text || '';
  text = text || msg.text || '';
  text = text || msg.message?.imageMessage?.caption || '';

  if (!phoneNumber || !text) {
    return null;
  }

  return { phoneNumber, text };
}

router.post('/whatsapp', async (req, res) => {
  try {
    const body = req.body;

    logger.info('Webhook received', {
      bodyPreview: JSON.stringify(body).slice(0, 300),
      contentType: req.headers['content-type'],
    });

    const messages = extractMessages(body);

    if (messages.length === 0) {
      logger.warn('No messages found in webhook payload', { body: JSON.stringify(body).slice(0, 200) });
      return res.status(200).json({ status: 'ok', messages: 0 });
    }

    const processed = [];

    for (const msg of messages) {
      const extracted = extractPhoneAndText(msg);
      if (!extracted) continue;

      logger.info(`Processing message from ${extracted.phoneNumber}: "${extracted.text.slice(0, 100)}"`);

      setImmediate(() => {
        handleIncomingMessage(extracted.phoneNumber, extracted.text).catch((err) => {
          logger.error('Error processing message', {
            phoneNumber: extracted.phoneNumber,
            error: err.message,
          });
        });
      });

      processed.push(extracted.phoneNumber);
    }

    res.status(200).json({ status: 'ok', messages: processed.length });
  } catch (err) {
    logger.error('Webhook error', { error: err.message });
    res.status(200).json({ status: 'error', message: err.message });
  }
});

router.post('/whatsapp/echo', async (req, res) => {
  try {
    const body = req.body;
    const messages = extractMessages(body);
    const results = [];

    for (const msg of messages) {
      const extracted = extractPhoneAndText(msg);
      if (!extracted) continue;

      const { sendText } = require('../whatsapp/evolution');
      await sendText(extracted.phoneNumber, `Echo: ${extracted.text}`);
      results.push({ phone: extracted.phoneNumber });
    }

    res.status(200).json({ status: 'ok', echoes: results.length });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

module.exports = router;
