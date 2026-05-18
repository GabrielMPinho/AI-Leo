const { Anthropic } = require('@anthropic-ai/sdk');
const OpenAI = require('openai');
const axios = require('axios');
const logger = require('../logger');

let anthropicClient = null;
let openaiClient = null;
let provider = null;

function initialize() {
  provider = process.env.LLM_PROVIDER || 'anthropic';

  if (provider === 'anthropic') {
    if (!process.env.LLM_API_KEY) {
      throw new Error('LLM_API_KEY environment variable is required for Anthropic');
    }
    anthropicClient = new Anthropic({ apiKey: process.env.LLM_API_KEY });
    logger.info('LLM client initialized: Anthropic');
  } else if (provider === 'openai') {
    if (!process.env.LLM_API_KEY) {
      throw new Error('LLM_API_KEY environment variable is required for OpenAI');
    }
    openaiClient = new OpenAI({ apiKey: process.env.LLM_API_KEY });
    logger.info('LLM client initialized: OpenAI');
  } else if (provider === 'ollama') {
    logger.info('LLM client initialized: Ollama (local)');
  } else {
    throw new Error(`Unsupported LLM provider: ${provider}. Use: anthropic, openai, or ollama`);
  }
}

async function sendMessage(systemPrompt, messages, options = {}) {
  const model = options.model || process.env.LLM_MODEL || getDefaultModel();
  const maxTokens = options.maxTokens || 600;
  const temperature = options.temperature ?? 0.7;
  const useJson = options.json !== false;

  try {
    if (provider === 'anthropic') {
      const response = await anthropicClient.messages.create({
        model,
        max_tokens: maxTokens,
        temperature,
        system: systemPrompt,
        messages: messages.map(m => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content,
        })),
      });

      return response.content[0].text;
    }

    if (provider === 'openai') {
      const response = await openaiClient.chat.completions.create({
        model,
        max_tokens: maxTokens,
        temperature,
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages.map(m => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: m.content,
          })),
        ],
      });

      return response.choices[0].message.content;
    }

    if (provider === 'ollama') {
      const ollamaUrl = process.env.OLLAMA_URL || 'http://localhost:11434';

      const ollamaMessages = [
        { role: 'system', content: systemPrompt },
        ...messages.map(m => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content,
        })),
      ];

      const body = {
        model,
        messages: ollamaMessages,
        stream: false,
        options: {
          temperature,
          num_predict: maxTokens,
        },
      };
      if (useJson) body.format = 'json';

      const response = await axios.post(`${ollamaUrl}/api/chat`, body, { timeout: 60000 });

      return response.data.message.content;
    }
  } catch (err) {
    logger.error(`LLM API error`, { error: err.message, provider });
    throw err;
  }
}

function getDefaultModel() {
  if (provider === 'anthropic') return 'claude-sonnet-4-20250514';
  if (provider === 'openai') return 'gpt-4o';
  if (provider === 'ollama') return 'llama3.2';
  return 'llama3.2';
}

module.exports = { initialize, sendMessage };
