const { v4: uuidv4 } = require('uuid');
const logger = require('../logger');

class SessionManager {
  constructor() {
    this.sessions = new Map();
    this.timeout = 15 * 60 * 1000;
    this.cleanupInterval = setInterval(() => this._cleanup(), 5 * 60 * 1000);
  }

  getOrCreate(phoneNumber) {
    if (this.sessions.has(phoneNumber)) {
      const session = this.sessions.get(phoneNumber);
      session.lastActivity = Date.now();
      return session;
    }

    const session = {
      id: uuidv4(),
      phoneNumber,
      createdAt: Date.now(),
      lastActivity: Date.now(),
      stage: 'boas_vindas',
      demand: null,
      demandDescription: '',
      collectedData: {
        nome_completo: null,
        cpf: null,
        email: null,
        convenio: null,
        horario_preferido: null,
      },
      fieldAttempts: {},
      messageHistory: [],
      awaitingResponse: false,
    };

    this.sessions.set(phoneNumber, session);
    logger.info(`New session created`, { phoneNumber, sessionId: session.id });
    return session;
  }

  get(phoneNumber) {
    return this.sessions.get(phoneNumber) || null;
  }

  updateStage(phoneNumber, stage) {
    const session = this.sessions.get(phoneNumber);
    if (session) {
      session.stage = stage;
      session.lastActivity = Date.now();
    }
  }

  updateCollectedData(phoneNumber, field, value) {
    const session = this.sessions.get(phoneNumber);
    if (session) {
      session.collectedData[field] = value;
      session.lastActivity = Date.now();
    }
  }

  incrementAttempt(phoneNumber, field) {
    const session = this.sessions.get(phoneNumber);
    if (session) {
      session.fieldAttempts[field] = (session.fieldAttempts[field] || 0) + 1;
      return session.fieldAttempts[field];
    }
    return 0;
  }

  setDemand(phoneNumber, demandId, description) {
    const session = this.sessions.get(phoneNumber);
    if (session) {
      session.demand = demandId;
      session.demandDescription = description;
      session.lastActivity = Date.now();
    }
  }

  addMessage(phoneNumber, role, content) {
    const session = this.sessions.get(phoneNumber);
    if (session) {
      session.messageHistory.push({ role, content, timestamp: Date.now() });
      if (session.messageHistory.length > 100) {
        session.messageHistory = session.messageHistory.slice(-50);
      }
    }
  }

  reset(phoneNumber) {
    this.sessions.delete(phoneNumber);
    logger.info(`Session reset`, { phoneNumber });
  }

  _cleanup() {
    const now = Date.now();
    let removed = 0;
    for (const [phone, session] of this.sessions.entries()) {
      if (now - session.lastActivity > this.timeout) {
        this.sessions.delete(phone);
        removed++;
      }
    }
    if (removed > 0) {
      logger.info(`Cleaned up ${removed} inactive sessions`);
    }
  }

  listActive() {
    const now = Date.now();
    const active = [];
    for (const [phone, session] of this.sessions.entries()) {
      active.push({
        phoneNumber: phone,
        sessionId: session.id,
        stage: session.stage,
        demand: session.demand,
        collectedData: session.collectedData,
        lastActivity: new Date(session.lastActivity).toISOString(),
        idleSeconds: Math.floor((now - session.lastActivity) / 1000),
      });
    }
    return active;
  }

  destroy() {
    clearInterval(this.cleanupInterval);
    this.sessions.clear();
  }
}

module.exports = new SessionManager();
