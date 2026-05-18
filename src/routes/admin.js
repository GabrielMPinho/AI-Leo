const { Router } = require('express');
const { reloadConfig } = require('../config/loader');
const sessionManager = require('../session/manager');
const logger = require('../logger');

const router = Router();

router.post('/reload-config', (req, res) => {
  try {
    reloadConfig();
    logger.info('Configuration reloaded via admin endpoint');
    res.json({ status: 'ok', message: 'Configurações recarregadas com sucesso.' });
  } catch (err) {
    logger.error('Failed to reload config', { error: err.message });
    res.status(500).json({ status: 'error', message: err.message });
  }
});

router.get('/sessions', (req, res) => {
  try {
    const sessions = sessionManager.listActive();
    res.json({
      status: 'ok',
      activeSessions: sessions.length,
      sessions,
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

router.get('/sessions/:phone', (req, res) => {
  try {
    const session = sessionManager.get(req.params.phone);
    if (!session) {
      return res.status(404).json({ status: 'error', message: 'Sessão não encontrada.' });
    }

    const sensitive = { ...session };
    delete sensitive.messageHistory;

    res.json({ status: 'ok', session: sensitive });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

router.delete('/sessions/:phone', (req, res) => {
  try {
    sessionManager.reset(req.params.phone);
    res.json({ status: 'ok', message: 'Sessão resetada.' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

module.exports = router;
