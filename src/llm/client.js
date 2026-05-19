const { Anthropic } = require('@anthropic-ai/sdk');
const OpenAI = require('openai');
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
  } else {
    throw new Error(`Unsupported LLM provider: ${provider}. Use: anthropic or openai`);
  }
}

async function sendMessage(systemPrompt, messages, options = {}) {
  const model = options.model || process.env.LLM_MODEL || getDefaultModel();
  const maxTokens = options.maxTokens || 600;
  const temperature = options.temperature ?? 0.7;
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
  } catch (err) {
    logger.error(`LLM API error`, { error: err.message, provider });
    throw err;
  }
}

function getDefaultModel() {
  if (provider === 'anthropic') return 'claude-sonnet-4-20250514';
  if (provider === 'openai') return 'gpt-4o';
  return 'gpt-4o';
}

module.exports = { initialize, sendMessage };
