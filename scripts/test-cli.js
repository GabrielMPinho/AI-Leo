const readline = require('readline');
const path = require('path');

require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
process.env.LOG_LEVEL = 'silent';

const llm = require('../src/llm/client');
const { handleIncomingMessage } = require('../src/flow/handler');
const sessionManager = require('../src/session/manager');
const logger = require('../src/logger');

llm.initialize();

const originalSendMessage = llm.sendMessage;
llm.sendMessage = async (systemPrompt, messages, options) => {
  const result = await originalSendMessage(systemPrompt, messages, options);
  console.log(`\x1b[90m[LLM raw: ${(result || '(empty)').slice(0, 500)}]\x1b[0m`);
  return result;
};

const originalSendText = require('../src/whatsapp/evolution').sendText;
const originalSendToAttendant = require('../src/whatsapp/evolution').sendMessageToAttendant;

require('../src/whatsapp/evolution').sendText = async (to, text) => {
  console.log(`\n\x1b[36m[Chatbot]\x1b[0m ${text}\n`);
};

require('../src/whatsapp/evolution').sendMessageToAttendant = async (msg) => {
  console.log(`\n\x1b[33m[Encaminhado para atendente]\x1b[0m\n${msg}\n`);
};

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  prompt: '\x1b[32mVocê >\x1b[0m ',
});

console.log('\n\x1b[1m=== Chatbot Odontológico - Teste Interativo ===\x1b[0m');
console.log('Digite sua mensagem ou \x1b[31mexit\x1b[0m para sair.\n');

const phoneNumber = '5500000000000';

Object.keys(require.cache).forEach((key) => {
  if (key.includes(path.sep + 'flow' + path.sep)) {
    delete require.cache[key];
  }
});

rl.prompt();

rl.on('line', async (line) => {
  const text = line.trim();
  if (!text) {
    rl.prompt();
    return;
  }
  if (text.toLowerCase() === 'exit') {
    console.log('\nAté logo!\n');
    rl.close();
    return;
  }
  if (text.toLowerCase() === '/reset') {
    sessionManager.reset(phoneNumber);
    console.log('\n\x1b[31m[Sessão resetada]\x1b[0m\n');
    rl.prompt();
    return;
  }
  if (text.toLowerCase() === '/sessions') {
    console.log('\nSessões ativas:', JSON.stringify(sessionManager.listSessions?.() ?? [], null, 2), '\n');
    rl.prompt();
    return;
  }

  try {
    await handleIncomingMessage(phoneNumber, text);
  } catch (err) {
    console.log(`\n\x1b[31m[Erro]\x1b[0m ${err.message}`);
  }

  rl.prompt();
});

rl.on('close', () => {
  process.exit(0);
});
