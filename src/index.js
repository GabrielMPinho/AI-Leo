require('dotenv').config();

const express = require('express');
const logger = require('./logger');
const { loadConfig } = require('./config/loader');
const llm = require('./llm/client');
const rateLimiter = require('./middleware/rateLimiter');
const webhookRoutes = require('./routes/webhook');
const adminRoutes = require('./routes/admin');
const healthRoutes = require('./routes/health');

const PORT = process.env.PORT || 3000;

async function bootstrap() {
  try {
    logger.info('Starting chatbot odontológico...');

    loadConfig();

    llm.initialize();

    const app = express();

    app.use(express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        req.rawBody = buf.toString();
      },
    }));

    app.use('/webhook', rateLimiter, webhookRoutes);
    app.use('/admin', adminRoutes);
    app.use(healthRoutes);

    app.use((err, _req, res, _next) => {
      logger.error('Unhandled error', { error: err.message, stack: err.stack });
      res.status(500).json({ status: 'error', message: 'Internal server error' });
    });

    app.listen(PORT, () => {
      logger.info(`Server running on port ${PORT}`);
      logger.info(`Webhook endpoint: POST http://localhost:${PORT}/webhook/whatsapp`);
      logger.info(`Health check: GET http://localhost:${PORT}/health`);
      logger.info(`Admin reload: POST http://localhost:${PORT}/admin/reload-config`);
      logger.info(`Admin sessions: GET http://localhost:${PORT}/admin/sessions`);
    });
  } catch (err) {
    logger.error('Failed to bootstrap server', { error: err.message });
    process.exit(1);
  }
}

bootstrap();
