const fs = require('fs');
const path = require('path');
const logger = require('../logger');

const CONFIG_PATH = path.resolve(__dirname, '../../config');
const CONFIG_FILES = ['clinic', 'services', 'faqs', 'persona', 'flow'];

const config = {};

function loadConfig() {
  for (const name of CONFIG_FILES) {
    const filePath = path.join(CONFIG_PATH, `${name}.json`);
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      config[name] = JSON.parse(raw);
      logger.info(`Config loaded: ${name}.json`);
    } catch (err) {
      logger.error(`Failed to load ${name}.json: ${err.message}`);
      throw err;
    }
  }
  logger.info('All configuration files loaded successfully');
  return config;
}

function getConfig() {
  if (Object.keys(config).length === 0) {
    loadConfig();
  }
  return config;
}

function reloadConfig() {
  Object.keys(config).forEach((key) => delete config[key]);
  return loadConfig();
}

module.exports = { loadConfig, getConfig, reloadConfig };
