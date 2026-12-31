/**
 * SYNTH OS v2.0 — Shared Gemini API Client
 * Unified request pipeline for AI Mentor, Milestone Generator, BOM Scraper,
 * Skill Tree, and README Generator.
 * - Uses stable `gemini-2.5-flash` with fallback to `gemini-3-flash-preview`
 * - Automatic retry (max 2 retries: 1.5s, 3s) ONLY for HTTP 429 / 503
 * - Structured JSON extraction with markdown fence cleanup
 * - Exact console.error diagnostics and truthful user-facing error messages
 * - Broadcasts `synth:gemini` lifecycle events for the GEMINI API status badge
 */

const API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models/';

export const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-3-flash-preview'
];

const RETRYABLE_STATUSES = new Set([429, 503]);
const RETRY_DELAYS_MS = [1500, 3000];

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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isModelUnavailableError(status, message) {
  const lower = String(message || '').toLowerCase();
  return (
    status === 404 ||
    lower.includes('not found') ||
    lower.includes('not supported') ||
    lower.includes('deprecated')
  );
}

function isInvalidKeyError(status, message) {
  const lower = String(message || '').toLowerCase();
  return (
    status === 401 ||
    status === 403 ||
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission denied')
  );
}

function formatGeminiErrorMessage(status, apiMessage) {
  const detail = String(apiMessage || '').trim();
  const suffix = detail ? ` (${detail})` : '';

  if (isInvalidKeyError(status, detail)) {
    return `Neplatný nebo neoprávněný Gemini API klíč (HTTP ${status || 'AUTH'}). Zkontroluj klíč v SYS // ACCOUNT.`;
  }
  if (status === 429) {
    return `Překročen limit požadavků Gemini API (HTTP 429). Zkus to za chvíli znovu.${suffix}`;
  }
  if (status === 503) {
    return `Služba Gemini API je dočasně nedostupná / přetížená i po opakovaných pokusech (HTTP 503).${suffix}`;
  }
  if (status === 400) {
    return `Neplatný požadavek na Gemini API (HTTP 400)${suffix || '.'}`;
  }
  if (status) {
    return `Gemini API vrátilo chybu HTTP ${status}${detail ? `: ${detail}` : '.'}`;
  }
  return detail || 'Volání Gemini API selhalo.';
}

async function callModelEndpoint(modelName, apiKey, payload) {
  const url = `${API_BASE_URL}${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  } catch (networkErr) {
    console.error('[SYNTH Gemini API] Síťová chyba při volání modelu:', {
      model: modelName,
      error: networkErr
    });
    const err = new Error('Chyba sítě při komunikaci s Gemini API. Zkontroluj internetové připojení.');
    err.status = 0;
    err.cause = networkErr;
    throw err;
  }

  const rawBody = await response.text();
  let data = null;
  if (rawBody) {
    try {
      data = JSON.parse(rawBody);
    } catch {
      console.error('[SYNTH Gemini API] Neplatná ne-JSON odpověď ze serveru:', {
        model: modelName,
        status: response.status,
        rawBody: rawBody.slice(0, 800)
      });
      const err = new Error(`Neplatná odpověď ze serveru Gemini API (HTTP ${response.status}).`);
      err.status = response.status;
      err.rawBody = rawBody;
      throw err;
    }
  }

  if (!response.ok || data?.error) {
    const apiMessage = data?.error?.message || `HTTP ${response.status}`;
    console.error('[SYNTH Gemini API] API vrátilo chybu:', {
      model: modelName,
      status: response.status,
      apiStatus: data?.error?.status || null,
      apiMessage,
      rawBody: rawBody.slice(0, 800)
    });
    const err = new Error(formatGeminiErrorMessage(response.status, apiMessage));
    err.status = response.status;
    err.apiMessage = apiMessage;
    err.rawBody = rawBody;
    throw err;
  }

  const candidate = data?.candidates?.[0];
  const finishReason = candidate?.finishReason || '';
  const parts = candidate?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) {
    console.error('[SYNTH Gemini API] Prázdná odpověď bez parts:', {
      model: modelName,
      status: response.status,
      finishReason,
      rawBody: rawBody.slice(0, 800)
    });
    const reasonText = finishReason ? ` (důvod: ${finishReason})` : '';
    const err = new Error(`Gemini API vrátilo prázdnou odpověď${reasonText}.`);
    err.status = response.status;
    throw err;
  }

  const text = parts
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .join('')
    .trim();

  if (!text) {
    console.error('[SYNTH Gemini API] Odpověď neobsahuje žádný text:', {
      model: modelName,
      status: response.status,
      finishReason
    });
    const err = new Error('Gemini API nevrátilo žádný text.');
    err.status = response.status;
    throw err;
  }

  return { text, model: modelName };
}

/**
 * Unified execution core shared by AI Mentor, Milestone Generator, BOM Scraper,
 * Skill Tree, and README Generator.
 * - Retries up to 2 times (1.5s, 3s) ONLY on HTTP 429 / 503.
 * - Falls back to the next model in GEMINI_MODELS if a model is unavailable (404)
 *   or remains unavailable (503) after retries.
 */
async function executeWithFallbackAndRetry(apiKey, payload) {
  let lastError = null;

  for (let mIdx = 0; mIdx < GEMINI_MODELS.length; mIdx++) {
    const modelName = GEMINI_MODELS[mIdx];
    const hasNextModel = mIdx < GEMINI_MODELS.length - 1;

    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      try {
        return await callModelEndpoint(modelName, apiKey, payload);
      } catch (err) {
        lastError = err;

        // Retry ONLY for real HTTP 429 or 503 responses (max 2 retries: 1.5s, 3s)
        if (RETRYABLE_STATUSES.has(err.status) && attempt < RETRY_DELAYS_MS.length) {
          const delayMs = RETRY_DELAYS_MS[attempt];
          console.warn(
            `[SYNTH Gemini API] HTTP ${err.status} na modelu ${modelName}, pokus ${attempt + 1}/${RETRY_DELAYS_MS.length} za ${delayMs} ms...`
          );
          await sleep(delayMs);
          continue;
        }

        // Fallback to secondary model if current model is unavailable (404) or still 503 after retries
        if (
          hasNextModel &&
          (isModelUnavailableError(err.status, err.apiMessage || err.message) || err.status === 503)
        ) {
          console.warn(
            `[SYNTH Gemini API] Přepínám z modelu ${modelName} na záložní ${GEMINI_MODELS[mIdx + 1]} (HTTP ${err.status || 'ERR'}).`
          );
          break;
        }

        throw err;
      }
    }
  }

  throw lastError || new Error('Volání Gemini API selhalo.');
}

/**
 * Strips optional ```json ... ``` markdown code fences and parses JSON safely.
 */
export function parseGeminiJson(rawText) {
  const raw = String(rawText || '').trim();
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch (primaryErr) {
    // Attempt extracting outermost JSON object or array if model added wrapper prose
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
        // try next candidate
      }
    }

    console.error('[SYNTH Gemini API] Chyba parsování JSON odpovědi:', {
      error: primaryErr.message,
      rawText: raw.slice(0, 1000)
    });
    const err = new Error('Chyba formátu odpovědi z Gemini API (neplatný JSON). Zkus to prosím znovu.');
    err.code = 'INVALID_JSON';
    throw err;
  }
}

/**
 * Broadcasts Gemini request lifecycle so the SYNTH OS dock badge shows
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

function buildTextPayload(options) {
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

  return payload;
}

/**
 * Generates text from Gemini API using unified fallback + 429/503 retry pipeline.
 * @param {{ systemInstruction?: string, prompt: string, temperature?: number, responseMimeType?: string, apiKey?: string }} options
 */
export async function generateGeminiText(options) {
  const apiKey = (options?.apiKey || getStoredGeminiKey()).trim();
  if (!apiKey) {
    throw new Error('Chybí Gemini API klíč. Nastav jej v SYS // ACCOUNT.');
  }
  const payload = buildTextPayload(options);
  return trackGeminiRequest(() => executeWithFallbackAndRetry(apiKey, payload));
}

/**
 * Calls Gemini API expecting a structured JSON object/array back.
 * Keeps GEMINI API status on WORKING through JSON parsing and sets ERROR on invalid format.
 */
export async function generateGeminiJson(options) {
  const apiKey = (options?.apiKey || getStoredGeminiKey()).trim();
  if (!apiKey) {
    throw new Error('Chybí Gemini API klíč. Nastav jej v SYS // ACCOUNT.');
  }
  const payload = buildTextPayload({
    ...options,
    responseMimeType: 'application/json'
  });

  return trackGeminiRequest(async () => {
    const { text, model } = await executeWithFallbackAndRetry(apiKey, payload);
    return {
      data: parseGeminiJson(text),
      model
    };
  });
}

/**
 * Multi-turn chat generation for AI Mentor using the exact same endpoint,
 * model list, retry, and error handling pipeline.
 * @param {{ systemInstruction?: string, messages: Array<{ role: string, text: string }>, temperature?: number, apiKey?: string }} options
 */
export async function generateGeminiChat(options) {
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

  return trackGeminiRequest(() => executeWithFallbackAndRetry(apiKey, payload));
}
