/**
 * SYNTH OS v2.0 — Shared Gemini API Client
 * Uses stable `gemini-2.5-flash` with automatic fallback to `gemini-3-flash-preview`
 * if a model endpoint is unavailable. Supports text generation and structured JSON
 * responses for AI Roadmap, BOM Scraper, Skill Tree, and AI Mentor.
 */

const API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models/';

export const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-3-flash-preview'
];

export function getStoredGeminiKey() {
  return (
    localStorage.getItem('SYNTH_API_KEY') ||
    localStorage.getItem('GEMINI_API_KEY') ||
    ''
  ).trim();
}

export function hasGeminiKey() {
  return getStoredGeminiKey().length > 0;
}

function isModelUnavailableError(status, message) {
  const lower = String(message || '').toLowerCase();
  return (
    status === 404 ||
    lower.includes('not found') ||
    lower.includes('not supported') ||
    lower.includes('deprecated') ||
    lower.includes('unavailable')
  );
}

async function callModelEndpoint(modelName, apiKey, payload) {
  const url = `${API_BASE_URL}${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`Neplatná odpověď z Gemini API (HTTP ${response.status}).`);
  }

  if (!response.ok || data.error) {
    const err = new Error(data?.error?.message || `Gemini API chyba (HTTP ${response.status}).`);
    err.status = response.status;
    throw err;
  }

  const candidate = data?.candidates?.[0];
  const parts = candidate?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) {
    throw new Error('Gemini API vrátilo prázdnou odpověď.');
  }

  const text = parts
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .join('')
    .trim();

  if (!text) {
    throw new Error('Gemini API nevrátilo žádný text.');
  }

  return { text, model: modelName };
}

/**
 * Generates text from Gemini API with automatic fallback across GEMINI_MODELS.
 * @param {{ systemInstruction?: string, prompt: string, temperature?: number, responseMimeType?: string, apiKey?: string }} options
 */
async function generateGeminiTextCore(options) {
  const apiKey = (options?.apiKey || getStoredGeminiKey()).trim();
  if (!apiKey) {
    throw new Error('Chybí Gemini API klíč. Nastav jej v SYS // ACCOUNT.');
  }

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [{ text: String(options?.prompt || '') }]
      }
    ],
    generationConfig: {
      temperature: typeof options?.temperature === 'number' ? options.temperature : 0.3
    }
  };

  if (options?.systemInstruction) {
    payload.systemInstruction = {
      parts: [{ text: String(options.systemInstruction) }]
    };
  }

  if (options?.responseMimeType) {
    payload.generationConfig.responseMimeType = options.responseMimeType;
  }

  let lastError = null;
  for (let i = 0; i < GEMINI_MODELS.length; i++) {
    const modelName = GEMINI_MODELS[i];
    try {
      return await callModelEndpoint(modelName, apiKey, payload);
    } catch (err) {
      lastError = err;
      const hasNext = i < GEMINI_MODELS.length - 1;
      if (hasNext && isModelUnavailableError(err.status, err.message)) {
        continue;
      }
      throw err;
    }
  }

  throw lastError || new Error('Volání Gemini API selhalo.');
}

function parseJsonLoose(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Attempt extracting outermost JSON object or array
    const firstObj = cleaned.indexOf('{');
    const lastObj = cleaned.lastIndexOf('}');
    const firstArr = cleaned.indexOf('[');
    const lastArr = cleaned.lastIndexOf(']');

    const candidates = [];
    if (firstObj !== -1 && lastObj > firstObj) {
      candidates.push(cleaned.slice(firstObj, lastObj + 1));
    }
    if (firstArr !== -1 && lastArr > firstArr) {
      candidates.push(cleaned.slice(firstArr, lastArr + 1));
    }

    for (const candidate of candidates) {
      try {
        return JSON.parse(candidate);
      } catch {
        // try next
      }
    }
    throw new Error('AI vrátilo odpověď v neplatném JSON formátu. Zkus to prosím znovu.');
  }
}

/**
 * Calls Gemini API expecting a structured JSON object/array back.
 */
export async function generateGeminiJson(options) {
  const { text, model } = await generateGeminiText({
    ...options,
    responseMimeType: 'application/json'
  });
  return {
    data: parseJsonLoose(text),
    model
  };
}

/**
 * Multi-turn chat generation for AI Mentor using GEMINI_MODELS fallback.
 * @param {{ systemInstruction?: string, messages: Array<{ role: string, text: string }>, temperature?: number, apiKey?: string }} options
 */
async function generateGeminiChatCore(options) {
  const apiKey = (options?.apiKey || getStoredGeminiKey()).trim();
  if (!apiKey) {
    throw new Error('Chybí Gemini API klíč. Nastav jej v SYS // ACCOUNT.');
  }

  const rawMessages = Array.isArray(options?.messages) ? options.messages : [];
  const contents = rawMessages
    .filter((m) => typeof m?.text === 'string' && m.text.trim().length > 0)
    .map((m) => ({
      role: m.role === 'model' || m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text.trim() }]
    }));

  if (contents.length === 0) {
    throw new Error('Zadej zprávu pro AI Mentora.');
  }

  const payload = {
    contents,
    generationConfig: {
      temperature: typeof options?.temperature === 'number' ? options.temperature : 0.45
    }
  };

  if (options?.systemInstruction) {
    payload.systemInstruction = {
      parts: [{ text: String(options.systemInstruction) }]
    };
  }

  let lastError = null;
  for (let i = 0; i < GEMINI_MODELS.length; i++) {
    const modelName = GEMINI_MODELS[i];
    try {
      return await callModelEndpoint(modelName, apiKey, payload);
    } catch (err) {
      lastError = err;
      const hasNext = i < GEMINI_MODELS.length - 1;
      if (hasNext && isModelUnavailableError(err.status, err.message)) {
        continue;
      }
      throw err;
    }
  }

  throw lastError || new Error('Volání AI Mentora selhalo.');
}

/**
 * Broadcasts Gemini request lifecycle so the SYNTH OS dock badge can show
 * ACTIVE / WORKING / ERROR (consumed by js/shell.js via window event).
 */
function emitGeminiStatus(phase, ok) {
  try {
    window.dispatchEvent(new CustomEvent('synth:gemini', { detail: { phase, ok } }));
  } catch {
    // non-browser context - ignore
  }
}

async function trackGeminiRequest(task) {
  emitGeminiStatus('start');
  try {
    const result = await task();
    emitGeminiStatus('end', true);
    return result;
  } catch (err) {
    emitGeminiStatus('end', false);
    throw err;
  }
}

/**
 * Generates text from Gemini API with automatic fallback across GEMINI_MODELS.
 */
export async function generateGeminiText(options) {
  const apiKey = (options?.apiKey || getStoredGeminiKey()).trim();
  if (!apiKey) {
    throw new Error('Chybí Gemini API klíč. Nastav jej v SYS // ACCOUNT.');
  }
  return trackGeminiRequest(() => generateGeminiTextCore({ ...options, apiKey }));
}

/**
 * Multi-turn chat generation for AI Mentor using GEMINI_MODELS fallback.
 */
export async function generateGeminiChat(options) {
  const apiKey = (options?.apiKey || getStoredGeminiKey()).trim();
  if (!apiKey) {
    throw new Error('Chybí Gemini API klíč. Nastav jej v SYS // ACCOUNT.');
  }
  return trackGeminiRequest(() => generateGeminiChatCore({ ...options, apiKey }));
}
