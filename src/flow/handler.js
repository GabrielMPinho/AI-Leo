const sessionManager = require('../session/manager');
const llm = require('../llm/client');
const evolution = require('../whatsapp/evolution');
const logger = require('../logger');
const { getConfig } = require('../config/loader');

const STAGE_ORDER = [
  'boas_vindas',
  'aguardando_demanda',
  'aguardando_nome',
  'aguardando_cpf',
  'aguardando_email',
  'aguardando_convenio',
  'aguardando_horario',
  'aguardando_confirmacao',
];

const MENU_OPCOES = {
  '1': { id: 'agendamento_rotina',  nome: 'Agendamento de consulta'        },
  '2': { id: 'duvidas_gerais',      nome: 'Informações e dúvidas'          },
  '3': { id: 'urgencia_dor',        nome: 'Urgência / Dor'                 },
  '4': { id: 'reclamacao',          nome: 'Reclamação ou sugestão'         },
  '5': { id: 'cancelamento',        nome: 'Cancelar ou remarcar consulta'  },
  '6': { id: 'outros',              nome: 'Outro assunto'                  },
};

const FIELD_BY_STAGE = {
  aguardando_nome: 'nome_completo',
  aguardando_cpf: 'cpf',
  aguardando_email: 'email',
  aguardando_convenio: 'convenio',
  aguardando_horario: 'horario_preferido',
};

const STAGE_BY_FIELD = {
  nome_completo: 'aguardando_nome',
  cpf: 'aguardando_cpf',
  email: 'aguardando_email',
  convenio: 'aguardando_convenio',
  horario_preferido: 'aguardando_horario',
};

function validarCpf(cpf) {
  const digits = cpf.replace(/\D/g, '');
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += parseInt(digits[i]) * (10 - i);
  let remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  if (remainder !== parseInt(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += parseInt(digits[i]) * (11 - i);
  remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  if (remainder !== parseInt(digits[10])) return false;

  return true;
}

function pareceTentativaCpf(text) {
  const digits = text.replace(/\D/g, '');
  return digits.length >= 9;
}

const SAUDACOES = ['ola', 'olá', 'oi', 'oie', 'oii', 'bom dia', 'boa tarde', 'boa noite', 'hey', 'alo', 'alô'];

const NAO_SAO_NOMES = [
  'urgencia', 'urgência', 'urgente', 'emergencia', 'emergência',
  'particular', 'convenio', 'convênio', 'consulta', 'agendar',
  'agendamento', 'retorno', 'cancelar', 'remarcar', 'exame',
  'documento', 'limpeza', 'clareamento', 'implante', 'ok',
  'okay', 'sim', 'nao', 'não', 'talvez', 'qualquer', 'nenhum',
  'outro', 'outros'
];

function extrairNome(text) {
  const t = text.trim();
  const lower = t.toLowerCase();

  if (SAUDACOES.includes(lower)) return null;
  if (NAO_SAO_NOMES.includes(lower)) return null;

  // "meu nome é X" / "sou X" / "me chamo X"
  const prefixed = t.match(/(?:meu nome (?:e|é) |sou |me chamo |chamo-me )(.+?)(?:[,.\!?]|$)/i);
  if (prefixed) {
    const candidate = prefixed[1].trim();
    if (NAO_SAO_NOMES.includes(candidate.toLowerCase())) return null;
    return toTitleCase(candidate);
  }

  // Texto com 2+ palavras, só letras e espaços = provavelmente nome
  if (/^[a-záéíóúàâêôãõçA-ZÁÉÍÓÚÀÂÊÔÃÕÇ\s]+$/.test(t) && t.split(/\s+/).length >= 2) {
    // Verifica se nenhuma palavra está na blacklist
    const words = t.toLowerCase().split(/\s+/);
    const hasBlacklisted = words.some(w => NAO_SAO_NOMES.includes(w));
    if (hasBlacklisted) return null;
    return toTitleCase(t);
  }

  // Palavra única com mais de 3 letras, só letras
  if (/^[a-záéíóúàâêôãõçA-ZÁÉÍÓÚÀÂÊÔÃÕÇ]+$/.test(t) && t.length > 3) {
    return toTitleCase(t);
  }

  return null;
}

function toTitleCase(str) {
  const minors = ['de', 'da', 'do', 'das', 'dos', 'e'];
  return str.toLowerCase().split(' ').map((w, i) =>
    i === 0 || !minors.includes(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w
  ).join(' ');
}

function extrairCpf(text) {
  const match = text.match(/\b(\d{3}\.?\d{3}\.?\d{3}-?\d{2})\b/);
  if (match) {
    const raw = match[1].replace(/\D/g, '');
    if (validarCpf(raw)) return raw;
  }
  return null;
}

function extrairEmail(text) {
  const match = text.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  return match ? match[1] : null;
}

function extrairConvenio(text) {
  const convenios = [
    'unimed', 'amil', 'bradesco dental', 'sulamerica odonto', 'sul[ -]america',
    'porto seguro odonto', 'odontoprev', 'particular', 'privado', 'nenhum convênio', 'nenhum',
  ];
  for (const conv of convenios) {
    const match = text.match(new RegExp(conv, 'i'));
    if (match) {
      let valor = match[0];
      if (/^privad/i.test(valor)) valor = 'particular';
      return valor;
    }
  }
  return null;
}

function extrairHorario(text) {
  if (text.includes('?')) return null;

  const flexivel = /qualquer|tanto faz|qualquer um|livre|disponível|disponivel|sem preferência|sem preferencia|pode ser qualquer|fica a seu critério|fica a seu criterio|pode escolher|escolhe você|escolhe vc|você escolhe|vc escolhe|me encaixe|me encaixa|pode encaixar|no que tiver|no que houver|qualquer dia|qualquer horário|qualquer horario/i;
  if (flexivel.test(text)) return 'Livre - qualquer horário';

  const hasTime = /\b(segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo|tarde|\d{1,2}\s*h)\b/i.test(text);
  if (hasTime) return text.trim();

  return null;
}

function extractField(field, text) {
  switch (field) {
    case 'nome_completo': return extrairNome(text);
    case 'cpf': return extrairCpf(text);
    case 'email': return extrairEmail(text);
    case 'convenio': return extrairConvenio(text);
    case 'horario_preferido': return extrairHorario(text);
    default: return null;
  }
}

function validateHorario(text) {
  if (text === 'Livre - qualquer horário') return null;

  const lower = text.toLowerCase();
  if (/domingo/.test(lower)) return 'Nao atendemos domingo. Horario: segunda a sexta (13h as 19h) e sabado (13h as 18h).';
  if (/manh[aã]|madrugada|cedo|almoço|meio[ -]dia/.test(lower)) return 'Atendemos apenas a tarde (13h as 19h).';
  const matchHora = lower.match(/(\d{1,2})\s*h/i);
  if (matchHora) {
    const h = parseInt(matchHora[1], 10);
    if (h < 13) return 'Atendemos so a partir das 13h.';
    if (h > 19) return 'Atendemos so ate as 19h.';
    if (lower.includes('sabado') && h > 18) return 'Sabado atendemos ate as 18h.';
  }
  return null;
}

function extractDemand(text) {
  const config = getConfig();
  const services = config.services || [];
  const lower = text.toLowerCase();
  for (const service of services) {
    const keywords = service.palavras_chave || [];
    for (const keyword of keywords) {
      if (!keyword) continue;
      if (lower.includes(keyword.toLowerCase())) return { id: service.id, nome: service.nome };
    }
  }
  return null;
}

function detectCorrection(text) {
  const lower = text.toLowerCase();
  if (/meu nome (não|nao) (é|e)/i.test(lower) ||
      /você errou meu nome/i.test(lower) ||
      /não me chamo/i.test(lower) ||
      /nao me chamo/i.test(lower) ||
      /esse (não|nao) (é|e) meu nome/i.test(lower)) return 'nome_completo';
  if (/meu cpf (não|nao) (é|e)/i.test(lower) ||
      /esse (não|nao) (é|e) meu cpf/i.test(lower)) return 'cpf';
  if (/meu email (não|nao) (é|e)/i.test(lower) ||
      /esse (não|nao) (é|e) meu email/i.test(lower)) return 'email';
  return null;
}

function detectConfirmation(text) {
  return /^(?:si[mh]|sim|pode ser|t[aá]|ok|okay|tudo certo|correto|isso mesmo|confirmo|pode|pode sim|confirmado|pode confirmar)/i.test(text.trim());
}

function detectCancellation(text) {
  return /^(?:n[aã]o|nao|nada|nenhum|errado|incorreto|t[aá] errado|quero cancelar|cancelar)/i.test(text.trim());
}

function detectarRecusa(text) {
  return /não quero|nao quero|prefiro não|prefiro nao|não vou|nao vou|não tenho|nao tenho|não possuo|nao possuo|pode pular|pula|sem email|sem e-mail|não informar|nao informar|deixa pra lá|deixa pra la|não precisa|nao precisa|tanto faz|não quero informar|nao quero informar/i.test(text.trim());
}

function proximaEtapa(stage) {
  const idx = STAGE_ORDER.indexOf(stage);
  if (idx >= 0 && idx < STAGE_ORDER.length - 1) return STAGE_ORDER[idx + 1];
  return stage;
}

function etapaAnterior(stage) {
  const idx = STAGE_ORDER.indexOf(stage);
  if (idx > 0) return STAGE_ORDER[idx - 1];
  return stage;
}

function buildStatefulPrompt(session, config) {
  const { clinic, persona } = config;

  function campoPreenchido(valor) {
    return valor !== null && valor !== undefined && String(valor).trim() !== '';
  }

  const coletado = [];
  if (campoPreenchido(session.collectedData.nome_completo))
    coletado.push(`nome: ${session.collectedData.nome_completo}`);
  if (campoPreenchido(session.collectedData.cpf))
    coletado.push(`CPF: ${session.collectedData.cpf}`);
  if (campoPreenchido(session.collectedData.email))
    coletado.push(`e-mail: ${session.collectedData.email}`);
  if (campoPreenchido(session.collectedData.convenio))
    coletado.push(`convênio: ${session.collectedData.convenio}`);
  if (campoPreenchido(session.collectedData.horario_preferido))
    coletado.push(`horário preferido: ${session.collectedData.horario_preferido}`);

  const falta = [];
  if (!campoPreenchido(session.collectedData.nome_completo))
    falta.push('nome completo');
  if (!campoPreenchido(session.collectedData.cpf))
    falta.push('CPF');
  if (!campoPreenchido(session.collectedData.email))
    falta.push('e-mail');
  if (!campoPreenchido(session.collectedData.convenio))
    falta.push('convênio (ou se é particular)');
  if (!campoPreenchido(session.collectedData.horario_preferido))
    falta.push('horário preferido');

  const proximoItem = falta[0] || null;

  return `Você é ${persona.nome}, recepcionista da ${clinic.nome}.
Seu jeito: ${persona.tom}.

Você está conversando com um paciente pelo WhatsApp. Sua missão é, ao longo
da conversa, conseguir de forma natural: nome completo, CPF, e-mail,
convênio (ou se é particular) e horário preferido para atendimento.

Nossos horários: segunda a sexta das ${clinic.horarios.segunda_a_sexta}, sábado ${clinic.horarios.sabado}.
Se o paciente disser que aceita qualquer horário ou pedir para você escolher, responda algo como 'Anotei como horário livre, nossa equipe vai confirmar com você!' e siga em frente. Não fique insistindo para ele escolher um horário específico.
Convênios aceitos: ${clinic.convenios_aceitos.join(', ')}.

${session.demand === 'cancelamento' ?
  'ATENÇÃO: Este paciente quer cancelar ou remarcar. Colete os dados normalmente para repassar à atendente.' : ''}
${session.demand === 'reclamacao' ?
  'ATENÇÃO: Este paciente tem uma reclamação. Seja especialmente empático e acolhedor.' : ''}
${session.demand === 'urgencia_dor' ?
  'ATENÇÃO: Este paciente está com dor ou urgência. Seja ágil e transmita prioridade no atendimento.' : ''}
O que você já sabe sobre esse paciente:
${coletado.length > 0 ? coletado.map(c => `- ${c}`).join('\n') : '- Ainda nada'}

O que você ainda precisa descobrir:
${falta.length > 0 ? falta.map(f => `- ${f}`).join('\n') : '- Tudo coletado!'}

${proximoItem ? `Agora, pergunte pelo ${proximoItem} de forma natural. Só esse. Não antecipe os outros.` : 'Todos os dados foram coletados. Peça confirmação de forma simpática.'}

Regras de comportamento:
- Fale como recepcionista gentil, não como sistema. Use linguagem informal e calorosa.
- Se o paciente fizer uma pergunta (preço, convênio, horário), responda e depois volte a pedir o dado que falta.
- Se o paciente corrigir algo ("meu nome não é esse"), peça desculpas e corrija.
- Nunca liste todos os dados que faltam de uma vez. Um por vez, no ritmo da conversa.
- Máximo 2 frases por resposta. Seja breve.
- Se o paciente recusar informar um dado, responda com naturalidade ('Tudo bem, sem problemas!') e siga para o próximo. Nunca peça de novo um dado que o paciente já recusou informar.
- Campos marcados como 'Não informado' já foram respondidos pelo paciente. NUNCA peça esses campos novamente. Trate 'Não informado' como resposta válida e definitiva.
- Nunca mencione "formulário", "sistema", "cadastro" ou "dados".
- Responda apenas texto puro.

Exemplos do tom correto:
- "Boa tarde! Que bom que você entrou em contato 😊 Pode me dizer seu nome?"
- "Entendido! E o seu CPF, tudo bem me passar?"
- "Claro, atendemos esse convênio sim! Ah, e qual seria o melhor horário pra você?"
- "Perfeito! Só mais uma coisinha — qual e-mail posso anotar?"`;
}

async function handleIncomingMessage(phoneNumber, text) {
  const session = sessionManager.getOrCreate(phoneNumber);
  sessionManager.addMessage(phoneNumber, 'user', text);
  const config = getConfig();
  const { flow, persona } = config;

  if (session.stage === 'boas_vindas') {
    sessionManager.updateStage(phoneNumber, 'aguardando_demanda');
    const welcomeMsg = persona.mensagem_boas_vindas
      .replace('{{clinic.nome}}', config.clinic.nome)
      .replace('{{persona.nome}}', persona.nome);
    sessionManager.addMessage(phoneNumber, 'assistant', welcomeMsg);
    await sendMessages(phoneNumber, [welcomeMsg]);
    return;
  }

  if (session.stage === 'aguardando_demanda') {
    const opcao = text.trim();

    // Paciente digitou número do menu
    if (MENU_OPCOES[opcao]) {
      const escolha = MENU_OPCOES[opcao];
      sessionManager.setDemand(phoneNumber, escolha.id, escolha.nome);
      sessionManager.updateStage(phoneNumber, 'aguardando_nome');

    // Paciente digitou texto livre (ex: "quero agendar")
    } else {
      const matched = extractDemand(text);
      if (matched) {
        sessionManager.setDemand(phoneNumber, matched.id, matched.nome);
        sessionManager.updateStage(phoneNumber, 'aguardando_nome');
      } else if (text.length > 3) {
        sessionManager.setDemand(phoneNumber, 'outros', text);
        sessionManager.updateStage(phoneNumber, 'aguardando_nome');
      } else {
        // Resposta inválida — reexibe o menu
        const reexibe = 'Não entendi sua escolha. 😊 Por favor, digite o número da opção:\n\n1️⃣ Agendamento de consulta\n2️⃣ Informações e dúvidas\n3️⃣ Urgência / Dor\n4️⃣ Reclamação ou sugestão\n5️⃣ Cancelar ou remarcar consulta\n6️⃣ Outro assunto';
        await sendMessages(phoneNumber, [reexibe]);
        sessionManager.addMessage(phoneNumber, 'assistant', reexibe);
        return;
      }
    }
    // Não faz return — deixa o fluxo continuar até o LLM responder
  }

  if (!session.demandDescription && text.length > 3) {
    const matched = extractDemand(text);
    if (matched) {
      sessionManager.setDemand(phoneNumber, matched.id, matched.nome);
      logger.info('Demand identified', { phoneNumber, demandId: matched.id, description: matched.nome });
    }
  }

  if (session.stage === 'aguardando_confirmacao') {
    if (detectConfirmation(text)) {
      await handleFinalization(phoneNumber, session);
      return;
    }
    if (detectCancellation(text)) {
      const lastCollected = flow.ordem_coleta.slice().reverse().find(f => session.collectedData[f]);
      if (lastCollected) {
        sessionManager.updateCollectedData(phoneNumber, lastCollected, null);
        sessionManager.updateStage(phoneNumber, STAGE_BY_FIELD[lastCollected]);
      }
      const msg = flow.mensagem_cancelar || 'Sem problemas! Vou ajustar entao.';
      await sendMessages(phoneNumber, [msg]);
      sessionManager.addMessage(phoneNumber, 'assistant', msg);
      return;
    }
    const confirmMsg = buildConfirmMessage(session, flow);
    await sendMessages(phoneNumber, [confirmMsg]);
    sessionManager.addMessage(phoneNumber, 'assistant', confirmMsg);
    return;
  }

  const correctionField = detectCorrection(text);
  if (correctionField && session.collectedData[correctionField]) {
    sessionManager.updateCollectedData(phoneNumber, correctionField, null);
    sessionManager.updateStage(phoneNumber, STAGE_BY_FIELD[correctionField]);
    const newValue = extractField(correctionField, text);
    if (newValue) {
      sessionManager.updateCollectedData(phoneNumber, correctionField, newValue);
      sessionManager.updateStage(phoneNumber, proximaEtapa(session.stage));
    }
  }

  if (session.stage === 'aguardando_horario' && !session.collectedData.horario_preferido) {
    const timeValue = extrairHorario(text);
    if (timeValue) {
      const warning = validateHorario(timeValue);
      if (warning) {
        await sendMessages(phoneNumber, [warning]);
        sessionManager.addMessage(phoneNumber, 'assistant', warning);
        return;
      }
      sessionManager.updateCollectedData(phoneNumber, 'horario_preferido', timeValue);
      sessionManager.updateStage(phoneNumber, proximaEtapa(session.stage));
    }
  } else {
    let advanced = true;
    while (advanced) {
      advanced = false;
      const stageField = FIELD_BY_STAGE[session.stage];
      if (stageField) {
        if (session.collectedData[stageField]) {
          sessionManager.updateStage(phoneNumber, proximaEtapa(session.stage));
          advanced = true;
        } else {
          if (detectarRecusa(text)) {
            sessionManager.updateCollectedData(phoneNumber, stageField, 'Não informado');
            sessionManager.updateStage(phoneNumber, proximaEtapa(session.stage));
            break;
          } else {
            const value = extractField(stageField, text);
            if (value) {
              sessionManager.updateCollectedData(phoneNumber, stageField, value);
              sessionManager.updateStage(phoneNumber, proximaEtapa(session.stage));
              advanced = true;
            }
          }
        }
      }
    }
  }

  if (session.stage === 'aguardando_cpf' && !session.collectedData.cpf && pareceTentativaCpf(text) && !extrairCpf(text)) {
    const errorMsg = flow.campos.cpf.mensagem_erro;
    await sendMessages(phoneNumber, [errorMsg]);
    sessionManager.addMessage(phoneNumber, 'assistant', errorMsg);
    const attempts = sessionManager.incrementAttempt(phoneNumber, 'cpf');
    if (attempts >= 3) {
      const escapeMsg = 'Vou te transferir para uma de nossas atendentes que vai te ajudar pessoalmente. Um momento! 😊';
      await sendMessages(phoneNumber, [escapeMsg]);
      await evolution.sendMessageToAttendant(`⚠️ Paciente ${phoneNumber} travou no campo CPF após 3 tentativas. Intervenção necessária.`);
      sessionManager.reset(phoneNumber);
      return;
    }
    return;
  }

  const allCollected = flow.ordem_coleta.every(f => {
    const val = session.collectedData[f];
    return val !== null && val !== undefined && String(val).trim() !== '';
  });
  if (allCollected && session.stage !== 'aguardando_confirmacao') {
    sessionManager.updateStage(phoneNumber, 'aguardando_confirmacao');
    const confirmMsg = buildConfirmMessage(session, flow);
    await sendMessages(phoneNumber, [confirmMsg]);
    sessionManager.addMessage(phoneNumber, 'assistant', confirmMsg);
    return;
  }

  const dadosStr = flow.ordem_coleta.map(f => `${f}: ${session.collectedData[f] || '(pendente)'}`).join(', ');
  const ctxMsg = `DADOS COLETADOS: ${dadosStr}`;

  const history = session.messageHistory
    .filter(m => !m.content.startsWith('DADOS COLETADOS:'))
    .slice(-10);

  const messages = [...history, { role: 'user', content: ctxMsg }];

  try {
    const systemPrompt = buildStatefulPrompt(session, config);
    const llmResponse = await llm.sendMessage(systemPrompt, messages, {
      maxTokens: 500,
      temperature: 0.7,
      json: false,
    });

    await sendMessages(phoneNumber, [llmResponse]);
    sessionManager.addMessage(phoneNumber, 'assistant', llmResponse);
  } catch (err) {
    logger.error('LLM error', { error: err.message, phoneNumber });
    await sendMessages(phoneNumber, ['Desculpe, estou com instabilidade. Pode repetir?']);
  }
}

function buildConfirmMessage(session, flow) {
  const d = session.collectedData;

  if (!d.nome_completo) {
    return 'Antes de confirmar, preciso do seu nome completo. Como você se chama? 😊';
  }

  return flow.mensagem_confirmacao
    ? flow.mensagem_confirmacao
        .replace('{{nome}}', d.nome_completo || '')
        .replace('{{cpf}}', d.cpf || '')
        .replace('{{email}}', d.email || '')
        .replace('{{convenio}}', d.convenio || '')
        .replace('{{horario}}', d.horario_preferido || '')
        .replace('{{demanda}}', session.demandDescription || '')
    : formatSummary(session) + '\n\nEstá tudo correto?';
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
  if (digits.length === 11) return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  return cpf;
}

module.exports = { handleIncomingMessage };
