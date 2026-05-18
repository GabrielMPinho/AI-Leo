const sessionManager = require('../session/manager');
const llm = require('../llm/client');
const evolution = require('../whatsapp/evolution');
const logger = require('../logger');
const { getConfig } = require('../config/loader');

function buildSystemPrompt() {
  const config = getConfig();
  const { clinic, services, faqs, persona } = config;

  const campos = Object.entries(config.flow.campos)
    .map(([key, c]) => `- ${c.descricao || key}`)
    .join('\n');

  return `Voce e ${persona.nome}, recepcionista da ${clinic.nome}. ${persona.tom}

OBJETIVO: Conversar naturalmente com o paciente e coletar estes dados:

${campos}

CLINICA:
- Horarios: seg-sex ${clinic.horarios.segunda_a_sexta}, sab ${clinic.horarios.sabado}
- Convenios: ${clinic.convenios_aceitos.join(', ')}

REGRAS:
- Seja natural como uma recepcionista de WhatsApp. Nao use frases prontas.
- Pergunte um dado de cada vez, sem pressa.
- Se o paciente perguntar algo (servicos, precos, convenios, horarios), responda antes de voltar a perguntar.
- NUNCA confirme ou finalize o atendimento. So colete os dados.
- Nao use JSON. Responda apenas texto puro, max 3 frases.
- Nao invente dados. Se o paciente nao disse o nome, nao o invente.`;
}

function extractPatientData(text) {
  const cpfMatch = text.match(/\b(\d{3}\.?\d{3}\.?\d{3}-?\d{2})\b/);
  if (cpfMatch) return { campo: 'cpf', valor: cpfMatch[1] };

  const emailMatch = text.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  if (emailMatch) return { campo: 'email', valor: emailMatch[1] };

  const nomeMatch = text.match(/(?:meu nome (?:e|é) |sou |me chamo |chamo-me )(.+?)(?:[,.\!?]|$)/i);
  if (nomeMatch) return { campo: 'nome_completo', valor: nomeMatch[1].trim() };

  const nomeSimples = text.match(/^(?:[Ee]u sou |[Ss]ou |[Mm]e chamo |[Mm]eu nome (?:e|é) )([A-ZÀ-Úa-zà-ú]+(?:\s+[A-ZÀ-Úa-zà-ú]+)+)$/);
  if (nomeSimples) return { campo: 'nome_completo', valor: nomeSimples[1].trim() };

  const convenios = [
    'unimed', 'amil', 'bradesco dental', 'sulamerica odonto', 'sul[ -]america',
    'porto seguro odonto', 'odontoprev', 'particular', 'privado', 'nenhum convênio', 'nenhum'
  ];
  for (const conv of convenios) {
    const convMatch = text.match(new RegExp(conv, 'i'));
    if (convMatch) {
      let valor = convMatch[0];
      if (/^privad/i.test(valor)) valor = 'particular';
      return { campo: 'convenio', valor };
    }
  }

  const nomeBare = text.match(/^([A-ZÀ-Ú][a-zà-ú]+(?:\s+(?:[A-ZÀ-Ú][a-zà-ú]+|d[aeio]s?))+)$/);
  if (nomeBare) {
    const words = nomeBare[1].split(/\s+/);
    if (words.length >= 2 && words.length <= 6) return { campo: 'nome_completo', valor: nomeBare[1].trim() };
  }

  if (!text.includes('?')) {
    const hasTime = /\b(segunda|terça|quarta|quinta|sexta|sábado|sabado|domingo|tarde|\d{1,2}\s*h)\b/i.test(text);
    if (hasTime) return { campo: 'horario_preferido', valor: text.trim() };
  }

  return null;
}

function validateHorario(text) {
  const lower = text.toLowerCase();

  if (/domingo/.test(lower)) {
    return 'Nao atendemos domingo. Horario: segunda a sexta (13h as 19h) e sabado (13h as 18h).';
  }

  if (/manh[aã]|madrugada|cedo|almoço|meio[ -]dia/.test(lower)) {
    return 'Atendemos apenas a tarde (13h as 19h).';
  }

  const matchHora = lower.match(/(\d{1,2})\s*h/i);
  if (matchHora) {
    const h = parseInt(matchHora[1], 10);
    if (h < 13) return 'Atendemos so a partir das 13h.';
    if (h > 19) return 'Atendemos so ate as 19h.';
    if (lower.includes('sabado') && h > 18) return 'Sabado atendemos ate as 18h.';
  }

  return null;
}

function detectConfirmation(text) {
  return /^(?:si[mh]|sim|pode ser|t[aá]|ok|okay|tudo certo|correto|isso mesmo|confirmo|pode|pode sim|confirmado|pode confirmar)/i.test(text.trim());
}

function detectCancellation(text) {
  return /^(?:n[aã]o|nao|nada|nenhum|errado|incorreto|t[aá] errado|quero cancelar|cancelar)/i.test(text.trim());
}

async function handleIncomingMessage(phoneNumber, text) {
  const session = sessionManager.getOrCreate(phoneNumber);
  sessionManager.addMessage(phoneNumber, 'user', text);
  const config = getConfig();
  const { flow, persona } = config;

  if (session.stage === 'boas_vindas') {
    sessionManager.updateStage(phoneNumber, 'conversando');
    const welcomeMsg = persona.mensagem_boas_vindas
      .replace('{{clinic.nome}}', config.clinic.nome)
      .replace('{{persona.nome}}', persona.nome);
    sessionManager.addMessage(phoneNumber, 'assistant', welcomeMsg);
    await sendMessages(phoneNumber, [welcomeMsg]);
  }

  const confirmou = detectConfirmation(text);
  const cancelou = detectCancellation(text);

  if (session.stage === 'aguardando_confirmacao') {
    if (confirmou) {
      await handleFinalization(phoneNumber, session);
      return;
    }
    if (cancelou) {
      sessionManager.updateStage(phoneNumber, 'conversando');
      const msg = flow.mensagem_cancelar || 'Sem problemas! Vou ajustar entao.';
      await sendMessages(phoneNumber, [msg]);
      sessionManager.addMessage(phoneNumber, 'assistant', msg);
      return;
    }
    sessionManager.updateStage(phoneNumber, 'conversando');
  }

  const extracted = extractPatientData(text);

  if (extracted && extracted.campo === 'horario_preferido') {
    const warning = validateHorario(extracted.valor);
    if (warning) {
      await sendMessages(phoneNumber, [warning]);
      sessionManager.addMessage(phoneNumber, 'assistant', warning);
      return;
    }
  }

  if (extracted) {
    sessionManager.updateCollectedData(phoneNumber, extracted.campo, extracted.valor);
  }

  const allFields = flow.ordem_coleta;
  const allCollected = allFields.every(f => Boolean(session.collectedData[f]));
  const dadosStr = allFields.map(f => `${f}: ${session.collectedData[f] || '(pendente)'}`).join(', ');

  const ctxMsg = `DADOS COLETADOS: ${dadosStr}`;

  const history = session.messageHistory
    .filter(m => !m.content.startsWith('DADOS COLETADOS:'))
    .slice(-10);

  const messages = [...history, { role: 'user', content: ctxMsg }];

  try {
    const systemPrompt = buildSystemPrompt();
    const llmResponse = await llm.sendMessage(systemPrompt, messages, {
      maxTokens: 500,
      temperature: 0.7,
      json: false,
    });

    if (allCollected) {
      sessionManager.updateStage(phoneNumber, 'aguardando_confirmacao');
      const confirmMsg = flow.mensagem_confirmacao
        ? flow.mensagem_confirmacao
            .replace('{{nome}}', session.collectedData.nome_completo || '')
            .replace('{{cpf}}', session.collectedData.cpf || '')
            .replace('{{email}}', session.collectedData.email || '')
            .replace('{{convenio}}', session.collectedData.convenio || '')
            .replace('{{horario}}', session.collectedData.horario_preferido || '')
            .replace('{{demanda}}', session.demandDescription || '')
        : formatSummary(session) + '\n\nEsta tudo correto?';
      await sendMessages(phoneNumber, [confirmMsg]);
      sessionManager.addMessage(phoneNumber, 'assistant', confirmMsg);
      return;
    }

    await sendMessages(phoneNumber, [llmResponse]);
    sessionManager.addMessage(phoneNumber, 'assistant', llmResponse);
  } catch (err) {
    logger.error('LLM error', { error: err.message, phoneNumber });
    await sendMessages(phoneNumber, ['Desculpe, estou com instabilidade. Pode repetir?']);
  }
}

async function sendMessages(phoneNumber, texts) {
  for (const text of texts) {
    try {
      await evolution.sendText(phoneNumber, text);
      await sleep(800);
    } catch (err) {
      logger.error('Failed to send message', { phoneNumber, error: err.message });
    }
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function handleFinalization(phoneNumber, session) {
  const config = getConfig();
  const { persona } = config;

  const summary = formatSummary(session);
  const formattedMessage = formatAttendantMessage(session, config);

  try {
    await evolution.sendMessageToAttendant(formattedMessage);
    logger.info('Attendant notified', { phoneNumber, sessionId: session.id });
  } catch (err) {
    logger.error('Failed to send to attendant', { phoneNumber, error: err.message });
  }

  const confirmationMsg = persona.mensagem_confirmacao_envio ||
    'Prontinho! Passei suas informacoes para nossa equipe. Em breve uma atendente entra em contato.';

  await sendMessages(phoneNumber, [summary, confirmationMsg]);
  sessionManager.reset(phoneNumber);
}

function formatSummary(session) {
  const { collectedData, demandDescription } = session;
  return `📋 *Resumo*
👤 Nome: ${collectedData.nome_completo || '---'}
🪪 CPF: ${formatCpf(collectedData.cpf || '---')}
📧 Email: ${collectedData.email || '---'}
💳 Convenio: ${collectedData.convenio || '---'}
🕐 Horario: ${collectedData.horario_preferido || '---'}
📌 Solicitacao: ${demandDescription || '---'}`;
}

function formatAttendantMessage(session, config) {
  const { collectedData, demandDescription } = session;
  const now = new Date();
  const hora = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const data = now.toLocaleDateString('pt-BR');

  return `🦷 *NOVO ATENDIMENTO*
👤 Cliente: ${collectedData.nome_completo || '---'}
🪪 CPF: ${formatCpf(collectedData.cpf || '---')}
📧 Email: ${collectedData.email || '---'}
💳 Convenio: ${collectedData.convenio || 'Particular'}
🕐 Horario: ${collectedData.horario_preferido || '---'}
📋 Demanda: ${demandDescription || 'Nao especificado'}
📅 Recebido: ${data} ${hora}`;
}

function formatCpf(cpf) {
  const digits = cpf.replace(/\D/g, '');
  if (digits.length === 11) {
    return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  }
  return cpf;
}

module.exports = { handleIncomingMessage };
