const axios = require('axios');
const logger = require('../logger');

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 2000;

function getBaseUrl() {
  return process.env.EVOLUTION_API_URL || 'http://localhost:8080';
}

function getHeaders() {
  return {
    'Content-Type': 'application/json',
    'apiKey': process.env.EVOLUTION_API_KEY || '',
  };
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendText(to, text, attempt = 1) {
  const instance = process.env.EVOLUTION_INSTANCE;
  const url = `${getBaseUrl()}/message/sendText/${instance}`;

  const payload = {
    number: to,
    text,
    delay: 1200,
    linkPreview: false,
  };

  try {
    logger.info(`Sending WhatsApp message`, { to, textLength: text.length, attempt });
    const response = await axios.post(url, payload, { headers: getHeaders(), timeout: 15000 });
    return response.data;
  } catch (err) {
    logger.error(`Failed to send WhatsApp message`, {
      to,
      error: err.message,
      attempt,
      maxRetries: MAX_RETRIES,
    });

    if (attempt < MAX_RETRIES) {
      await sleep(RETRY_DELAY_MS * attempt);
      return sendText(to, text, attempt + 1);
    }

    throw err;
  }
}

async function sendMessageToAttendant(formattedMessage) {
  const attendantNumber = process.env.ATTENDANT_NUMBER;
  if (!attendantNumber) {
    logger.warn('ATTENDANT_NUMBER not configured. Cannot forward message.');
    return;
  }

  return sendText(attendantNumber, formattedMessage);
}

module.exports = { sendText, sendMessageToAttendant };
