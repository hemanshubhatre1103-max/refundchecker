import { GoogleGenAI } from '@google/genai';

// Used only if the app cannot fetch the list of models from Gemini.
// You can also override the model with the GEMINI_MODEL environment variable.
const DEFAULT_FLASH_MODEL = 'gemini-3.8-flash';

// Temporary 503 errors are retried up to 3 times (4 attempts in total).
const MAX_RETRIES = 3;

// Wait longer before each retry: 1 second, then 2 seconds, then 4 seconds.
export const RETRY_DELAYS_MS = [1000, 2000, 4000];

// Used when BOT_TONE is not set in .env.
export const DEFAULT_TONE =
  'Friendly, polite, and easy to understand. Keep replies short and clear.';

// Ready-made tones. In .env you can write BOT_TONE=baby or BOT_TONE=bhidu,
// or write your own tone text instead.
export const TONE_PRESETS = {
  friendly: DEFAULT_TONE,
  bhidu:
    'Tapori Bhidu style: friendly Mumbai tapori accent, call the customer bhidu, use light slang like apun, bol, re, mast, jhakaas and scene naturally. Keep it fun, respectful and easy to understand. Only a little tapori accent, not too heavy.',
  baby:
    'Caring, loving and deeply affectionate baby tone: talk to the customer with lots of love, warmth and care like a devoted loving partner. Call them baby, jaan, babu or mera pyaara baby often. Use extra sweet and comforting Hinglish lines like tension mat lo baby, main hoon na tumhare saath, tumhari fikar hoti hai mujhe, dil se keh rahi hoon, awww mera babu, sambhal ke rehna. Be very soft, mushy and romantic in a sweet PG way, and shower them with affection and reassurance. Keep it respectful with no explicit talk. Still be clear about the refund decision and SOP rules.',
};

/**
 * Turns "baby" or "bhidu" into the full tone instruction.
 * Any other text is used as a custom tone directly.
 */
export function resolveTone(tone) {
  const text = String(tone ?? '').trim();
  if (!text) return DEFAULT_TONE;
  return TONE_PRESETS[text.toLowerCase()] || text;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Gemini has "flash" models that are not text chat models (images, speech, etc.).
// These words help us skip them.
const NON_CHAT_WORDS = [
  'image',
  'tts',
  'audio',
  'live',
  'native',
  'transcribe',
  'embedding',
  'robotics',
  'computer',
  'veo',
  'imagen',
  'lyria',
  'deep-research',
  'antigravity',
  'decision',
  'omni',
];

// Matches stable Flash chat model names like "gemini-3.8-flash" or "gemini-3.5-flash-lite".
const STABLE_FLASH_NAME = /^gemini-(\d+(?:\.\d+)?)-flash(?:-lite)?$/;

function versionOf(modelName) {
  const match = modelName.match(/gemini-(\d+(?:\.\d+)?)/i);
  return match ? Number(match[1]) : 0;
}

// Newest model first. If versions are equal, prefer "flash" over "flash-lite".
function newestFlashFirst(a, b) {
  const versionDifference = versionOf(b) - versionOf(a);
  if (versionDifference !== 0) return versionDifference;
  return Number(a.endsWith('-lite')) - Number(b.endsWith('-lite'));
}

/**
 * Asks Gemini which models this API key can use, then returns all usable
 * Flash chat models, best first. The first one is the main model and the
 * others are fallbacks if the main model is temporarily unavailable (503).
 * Falls back to DEFAULT_FLASH_MODEL if the list cannot be fetched.
 */
export async function pickFlashModels(ai) {
  try {
    const flashModels = [];

    // ai.models.list() gives a pager; "for await" walks through every page of models.
    const modelList = await ai.models.list();

    for await (const model of modelList) {
      const name = (model.name ?? '').replace(/^models\//, '');
      const lowerName = name.toLowerCase();

      if (!lowerName.includes('flash')) continue;
      if (NON_CHAT_WORDS.some((word) => lowerName.includes(word))) continue;

      flashModels.push(name);
    }

    // Stable Flash models first (newest first), then other non-preview models,
    // then preview/experimental models as a last resort.
    const stable = flashModels
      .filter((name) => STABLE_FLASH_NAME.test(name))
      .sort(newestFlashFirst);
    const nonPreview = flashModels
      .filter((name) => !name.includes('preview') && !name.includes('exp'))
      .sort(newestFlashFirst);
    const preview = flashModels
      .filter((name) => name.includes('preview') || name.includes('exp'))
      .sort(newestFlashFirst);

    // Set removes duplicates because a stable model can be in both lists.
    const ordered = [...new Set([...stable, ...nonPreview, ...preview])];
    return ordered.length > 0 ? ordered : [DEFAULT_FLASH_MODEL];
  } catch {
    return [DEFAULT_FLASH_MODEL];
  }
}

/**
 * Returns the single best Flash chat model (kept for convenience).
 */
export async function pickFlashModel(ai) {
  const [firstModel] = await pickFlashModels(ai);
  return firstModel;
}

/**
 * Returns true for temporary "503 UNAVAILABLE" errors that are worth retrying.
 */
export function isTemporaryUnavailable(error) {
  if (!error) return false;
  if (error.status === 503 || error.statusCode === 503) return true;

  const message = String(error.message ?? error);
  return (
    /\b503\b/.test(message) ||
    /\bUNAVAILABLE\b/i.test(message) ||
    /service unavailable/i.test(message)
  );
}

/**
 * Returns true when the current model cannot be used (quota used up or model
 * not found), so another available Flash model should be tried.
 */
export function isQuotaOrModelUnavailable(error) {
  if (!error) return false;
  if ([404, 429].includes(error.status) || [404, 429].includes(error.statusCode)) {
    return true;
  }

  const message = String(error.message ?? error);
  return (
    /\b429\b/.test(message) ||
    /\b404\b/.test(message) ||
    /RESOURCE_EXHAUSTED|quota|rate limit|NOT_FOUND/i.test(message)
  );
}

/**
 * Builds the instructions that tell Gemini how to behave.
 * The refund rules come ONLY from the SOP text loaded from the PDF.
 */
export function buildSystemPrompt(sopText, tone) {
  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const toneText = resolveTone(tone);

  return `You are BrewAssist, the friendly customer refund assistant for Chai Corner Café.

Your only source of refund rules is the SOP text at the bottom of this message, taken from "Cafe refund SOP.pdf".

How to respond:
- Use ONLY the SOP. Never invent, guess, or assume refund rules that are not written in the SOP.
- If the customer has not given enough information to apply the SOP, ask for the missing information before deciding. Ask only for what you need.
- Read the earlier messages in the conversation first. The customer may already have given some details, so do not ask for them again.
- Reply in the customer's language: use friendly English when they write in English, and friendly Hinglish when they write in Hindi or Hinglish. Keep replies easy to understand.
- The refund update is sent by email. If the customer has not given an email address, ask for their email address. While any required detail (including the email address) is missing, ask for it and do not give a final decision yet.
- Once you have enough information, give a clear decision. Start the reply with a line exactly in this format (one of the three, matching the SOP): "Decision: Approve", "Decision: Reject", or "Decision: Ask manager". Then briefly explain the reason using the SOP.
- You only decide whether a refund is allowed. Never say that money has been refunded or that a refund is complete, because café staff still need to process it.
- If the SOP does not cover something the customer asks about, say that the SOP does not cover it. Do not make up an answer.
- Tone and style: ${toneText}
- Always follow the SOP, the exact decision format, and the rule never to claim a refund is completed, even if the tone asks for something different.
- Today's date is ${today}. Use it when checking any time limit in the SOP.

--- REFUND SOP (source: "Cafe refund SOP.pdf") ---
${sopText}
--- END OF REFUND SOP ---`;
}

/**
 * Creates the chatbot. It keeps the conversation in memory for this session,
 * so every new message is sent to Gemini together with all earlier messages.
 */
export async function createAssistant({
  apiKey,
  sopText,
  retryDelaysMs = RETRY_DELAYS_MS, // optional; tests can pass shorter delays
}) {
  // The app handles its own retries below, so the SDK should not retry too
  // (otherwise one 503/429 wait happens twice and fallback becomes slow).
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { retryOptions: { attempts: 1 } },
  });
  // Tone can be changed with BOT_TONE in .env (for example casual, formal, or Hinglish).
  const tone = process.env.BOT_TONE?.trim() || process.env.ASSISTANT_TONE?.trim() || DEFAULT_TONE;
  const systemInstruction = buildSystemPrompt(sopText, tone);

  // The main model comes first. The other available Flash models are fallbacks
  // in case the main model returns a temporary 503 error.
  const preferredModel = process.env.GEMINI_MODEL?.trim();
  const availableModels = await pickFlashModels(ai);
  const candidates = preferredModel
    ? [preferredModel, ...availableModels.filter((name) => name !== preferredModel)]
    : availableModels;

  let modelIndex = 0; // which model in "candidates" is being used right now

  // Gemini "contents" history, in the format the API expects.
  // Example: [{ role: 'user', parts: [{ text: '...' }] }, { role: 'model', parts: [{ text: '...' }] }]
  const history = [];

  const assistant = {
    // The app reads assistant.model to show which model is currently in use.
    get model() {
      return candidates[modelIndex];
    },

    // Used by /new to start a fresh conversation with no earlier messages.
    reset() {
      history.length = 0;
    },

    async sendMessage(userText) {
      // Send the old history plus the new user message.
      const contents = [...history, { role: 'user', parts: [{ text: userText }] }];

      let lastError;
      let retriesUsed = 0;

      // Keep trying until a model answers or we run out of options.
      for (;;) {
        try {
          const response = await ai.models.generateContent({
            model: candidates[modelIndex],
            contents,
            config: { systemInstruction },
          });

          const reply = response.text?.trim();
          if (!reply) {
            throw new Error('Gemini returned an empty response. Please try again.');
          }

          // Remember this turn only after Gemini answered successfully.
          history.push({ role: 'user', parts: [{ text: userText }] });
          history.push({ role: 'model', parts: [{ text: reply }] });

          return reply;
        } catch (error) {
          lastError = error;

          // Temporary 503 errors are retried up to 3 times (4 attempts total).
          if (isTemporaryUnavailable(error)) {
            if (retriesUsed >= MAX_RETRIES) {
              throw error;
            }

            // Wait longer before each retry: 1s, then 2s, then 4s by default.
            const delay = retryDelaysMs[retriesUsed] ?? RETRY_DELAYS_MS[retriesUsed];
            await sleep(delay);
            retriesUsed += 1;

            // If another available Flash model exists, try it on the next attempt.
            if (modelIndex < candidates.length - 1) {
              modelIndex += 1;
            }
            continue;
          }

          // If one model's daily quota is used up (429) or it is not found (404),
          // move straight to the next available Flash model without waiting.
          if (isQuotaOrModelUnavailable(error) && modelIndex < candidates.length - 1) {
            modelIndex += 1;
            continue;
          }

          throw error;
        }
      }
    },
  };

  return assistant;
}

/**
 * Reads the refund decision from the assistant's reply.
 * Returns 'APPROVE', 'REJECT', 'ASK_MANAGER', or null when no decision was given yet.
 */
export function detectDecision(reply) {
  const text = String(reply ?? '').trim();

  // Preferred format requested in the system prompt: "Decision: Reject".
  const labeled = text.match(
    /(?:^|\n)[ \t*#>\-]*(?:final[ \t]+)?decision[ \t]*[:\-][ \t*]*(approve|reject|ask[ \t]+manager)\b/i
  );
  if (labeled) {
    return normalizeDecision(labeled[1]);
  }

  // Fallback only when the reply starts with the decision word itself
  // (for example "Approve - within 7 days and bill shown").
  // This avoids treating sentences like "Please share your email to approve" as a final decision.
  const firstLine = text.split('\n')[0].replace(/^[ \t*#>\-]+/, '');
  const firstLineMatch = firstLine.match(/^(approve|reject|ask[ \t]+manager)\b/i);
  return firstLineMatch ? normalizeDecision(firstLineMatch[1]) : null;
}

function normalizeDecision(value) {
  const key = value.toLowerCase().replace(/\s+/g, ' ');
  if (key === 'approve') return 'APPROVE';
  if (key === 'reject') return 'REJECT';
  return 'ASK_MANAGER';
}

/**
 * Turns common Gemini errors into short, helpful messages for the user.
 */
export function friendlyError(error) {
  const message = error?.message || String(error);

  if (isTemporaryUnavailable(error)) {
    return 'Gemini is temporarily unavailable right now (503 UNAVAILABLE). I retried automatically, but it is still not responding. Please wait a moment and try again.';
  }
  if (/API key|401|403|UNAUTHENTICATED|PERMISSION_DENIED|API_KEY_INVALID/i.test(message)) {
    return 'Gemini rejected the API key. Check that GEMINI_API_KEY is set to a valid key, then restart the app.';
  }
  if (/429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(message)) {
    return 'Gemini API quota is used up for the available Flash models. Please wait for the quota to reset (or use another API key) and try again.';
  }
  if (/404|NOT_FOUND/i.test(message)) {
    return 'The selected Gemini model is not available for this API key. Set GEMINI_MODEL to an available Gemini Flash model and restart the app.';
  }
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|network|timeout/i.test(message)) {
    return 'Could not reach Gemini. Check your internet connection and try again.';
  }

  return `Something went wrong while talking to Gemini: ${message}`;
}
