# 🤖 Chatbot Odontológico — MVP

Chatbot para atendimento de clínicas odontológicas via WhatsApp. Faz o primeiro contato com pacientes, coleta informações e encaminha um resumo estruturado para a atendente humana.

## Quick Start (TL;DR)

```bash
# 1. Instalar dependências
npm install

# 2. Configurar ambiente
cp .env.example .env
# Edite LLM_PROVIDER e LLM_API_KEY no .env

# 3. Iniciar a LLM local (Ollama)
ollama serve
ollama pull llama3.2

# 4. Iniciar servidor
npm start

# 5. Testar via CLI (sem WhatsApp)
node scripts/test-cli.js
```

---

## Comandos Essenciais

| Comando | Descrição |
|---------|-----------|
| `npm install` | Instalar dependências |
| `npm start` | Iniciar servidor (porta 3000) |
| `npm run dev` | Iniciar com hot-reload (watch) |
| `node scripts/test-cli.js` | Testar chatbot pelo terminal |
| `curl -X POST http://localhost:3000/admin/reload-config` | Recarregar config sem reiniciar |
| `docker compose up -d` | Subir Evolution API (integração WhatsApp) |

## Gerenciamento do Ollama

```bash
ollama serve              # Iniciar servidor Ollama
ollama pull llama3.2      # Baixar modelo (aproximadamente 2GB)
ollama pull qwen2.5:7b    # Alternativa com melhor português
ollama list               # Listar modelos baixados
ollama rm llama3.2        # Remover modelo
```

> O servidor Ollama precisa estar rodando (`ollama serve`) antes de iniciar o chatbot.

## Teste Interativo (CLI)

Sem precisar do Docker ou WhatsApp, teste o fluxo completo pelo terminal:

```bash
node scripts/test-cli.js
```

Comandos durante o teste:
- `/reset` — Resetar sessão atual
- `/sessions` — Listar sessões ativas
- `exit` — Sair

O script simula o WhatsApp exibindo as respostas no terminal e encaminhamentos para a atendente.

## Stack

- **Node.js** + **Express**
- **Anthropic Claude** ou **OpenAI** (LLM para processamento de linguagem)
- **Evolution API** (integração com WhatsApp)
- **Winston** (logs estruturados)

## Estrutura do Projeto

```
├── config/                  # Arquivos de configuração (editáveis)
│   ├── clinic.json          # Dados da clínica
│   ├── services.json        # Serviços oferecidos
│   ├── faqs.json            # Perguntas frequentes
│   ├── persona.json         # Personalidade do chatbot
│   └── flow.json            # Fluxo de coleta
├── src/
│   ├── index.js             # Servidor Express
│   ├── logger.js            # Logger estruturado
│   ├── config/loader.js     # Carregador de configurações
│   ├── session/manager.js   # Gerenciamento de sessões
│   ├── llm/client.js        # Cliente LLM (Anthropic/OpenAI)
│   ├── whatsapp/evolution.js# Integração Evolution API
│   ├── flow/handler.js      # Lógica do fluxo conversacional
│   ├── routes/
│   │   ├── webhook.js       # Webhook WhatsApp
│   │   ├── admin.js         # Rotas administrativas
│   │   └── health.js        # Health check
│   └── middleware/
│       └── rateLimiter.js   # Rate limiting por número
├── scripts/
│   ├── setup-evolution.sh   # Script de setup da Evolution API
│   └── test-cli.js          # Teste interativo pelo terminal
├── docker-compose.yml       # Evolution API container
├── .env.example             # Variáveis de ambiente
└── package.json
```

## Instalação

### 1. Clone e instale dependências

```bash
npm install
```

### 2. Configure o ambiente

```bash
cp .env.example .env
# Edite o .env com suas configurações
```

### 3. Suba a Evolution API (Docker)

```bash
docker compose up -d
```

Isso sobe a Evolution API na porta `8080` com webhook apontando para `http://host.docker.internal:3000/webhook/whatsapp`.

### 4. Conecte o WhatsApp

Acesse a interface da Evolution API em `http://localhost:8080` ou use o script:

```bash
bash scripts/setup-evolution.sh
```

Escaneie o QR Code com o WhatsApp.

### 5. Configure o LLM (opções)

**Opção A — Ollama (local, gratuito, MVP):**
```bash
# Instale o Ollama: https://ollama.com
# Baixe um modelo leve e bom em português:
ollama pull llama3.2
# ou para melhor qualidade em português:
ollama pull qwen2.5:7b

# Configure no .env:
LLM_PROVIDER=ollama
LLM_MODEL=llama3.2
# LLM_MODEL=qwen2.5:7b     # se preferir o Qwen
OLLAMA_URL=http://localhost:11434
LLM_API_KEY=
```

**Opção B — Anthropic Claude (nuvem):**
```env
LLM_PROVIDER=anthropic
LLM_API_KEY=sk-ant-...
LLM_MODEL=claude-sonnet-4-20250514
```

**Opção C — OpenAI (nuvem):**
```env
LLM_PROVIDER=openai
LLM_API_KEY=sk-...
LLM_MODEL=gpt-4o
```

### 6. Inicie o servidor

```bash
npm start
```

Para desenvolvimento com hot-reload:

```bash
npm run dev
```

## Fluxo de Atendimento

1. **Boas-vindas** → Chatbot se apresenta e pergunta como pode ajudar
2. **Identificação da demanda** → LLM classifica o motivo do contato
3. **Coleta de dados** → Nome, CPF, e-mail, convênio (1 por vez)
4. **Confirmação** → Resumo dos dados + pedido de confirmação
5. **Encaminhamento** → Mensagem formatada enviada para a atendente

## Personalização

Edite os arquivos em `/config/` para customizar tudo sem precisar mexer no código:

| Arquivo | O que customizar |
|---------|-----------------|
| `clinic.json` | Nome, endereço, horários, convênios, pagamento |
| `services.json` | Serviços, descrições e palavras-chave |
| `faqs.json` | Perguntas frequentes e respostas |
| `persona.json` | Nome do chatbot, tom, mensagens |
| `flow.json` | Ordem das perguntas e mensagens do fluxo |

Após editar, recarregue as configurações sem reiniciar:

```bash
curl -X POST http://localhost:3000/admin/reload-config
```

## Endpoints

| Método | Rota | Descrição |
|--------|------|-----------|
| POST | `/webhook/whatsapp` | Webhook da Evolution API |
| GET | `/health` | Health check |
| GET | `/admin/sessions` | Lista sessões ativas |
| POST | `/admin/reload-config` | Recarrega configurações |
| DELETE | `/admin/sessions/:phone` | Reseta sessão |

## Variáveis de Ambiente

| Variável | Descrição |
|----------|-----------|
| `EVOLUTION_API_URL` | URL da Evolution API |
| `EVOLUTION_API_KEY` | API Key da Evolution |
| `EVOLUTION_INSTANCE` | Nome da instância |
| `ATTENDANT_NUMBER` | Número da atendente (com DDI) |
| `LLM_PROVIDER` | `anthropic`, `openai` ou `ollama` |
| `LLM_API_KEY` | Chave da API (deixe vazio se usar ollama) |
| `LLM_MODEL` | Modelo do LLM |
| `OLLAMA_URL` | URL do Ollama (padrão: http://localhost:11434) |
| `PORT` | Porta do servidor |
| `LOG_LEVEL` | Nível de log (`info`, `debug`, `error`) |

## Testando o Webhook Manualmente

```bash
curl -X POST http://localhost:3000/webhook/whatsapp \
  -H "Content-Type: application/json" \
  -d '{
    "data": {
      "key": {
        "remoteJid": "5511999999999@s.whatsapp.net",
        "fromMe": false
      },
      "message": {
        "conversation": "Olá, gostaria de agendar uma consulta"
      }
    }
  }'
```

## Evoluções Futuras (pós-MVP)

- Redis para sessões em produção
- Filas (Bull/RabbitMQ) para mensagens
- Dashboard web para atendentes
- Histórico persistente em banco de dados
- Agendamento automático na agenda da clínica
