// ---------------------------------------------------------------------------
// AI client for RTIAssist.
//
// Calls the secure Supabase Edge Function `ai-rti`. The browser only sends the
// citizen's Supabase JWT — Groq/Gemini keys stay in Supabase secrets.
//
// Enable it by setting VITE_AI_ENABLED=true (local .env and Vercel) AFTER the
// function is deployed. Every helper returns null on failure, so callers can
// silently fall back to the rule-based templates in logic.js.
// ---------------------------------------------------------------------------

import { getSupabase } from './supabaseClient.js';

const AI_ENABLED = String(import.meta.env.VITE_AI_ENABLED ?? 'false').toLowerCase() === 'true';
const REQUEST_TIMEOUT_MS = 20000;

let lastError = '';

async function invoke(feature, payload = {}) {
  if (!AI_ENABLED) {
    lastError =
      'AI is turned off. Set VITE_AI_ENABLED=true after deploying the ai-rti Edge Function.';
    return null;
  }

  let timer;
  try {
    const request = getSupabase().functions.invoke('ai-rti', {
      body: { feature, ...payload },
    });

    const timeout = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('AI request timed out. The template draft is unchanged.')),
        REQUEST_TIMEOUT_MS,
      );
    });

    const { data, error } = await Promise.race([request, timeout]);

    if (error) throw new Error(error.message || 'AI function is not reachable');
    if (!data) throw new Error('AI function returned an empty response');
    if (data.ok === false) throw new Error(data.error || 'AI request failed');

    lastError = '';
    return data;
  } catch (err) {
    lastError = err?.message || String(err);
    if (import.meta.env.DEV) {
      // eslint-disable-next-line no-console
      console.warn(`[rtiassist:ai] ${feature} failed:`, lastError);
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const ai = {
  enabled: AI_ENABLED,
  lastError: () => lastError,

  /** Structured facts + likely department for a complaint. */
  extractFacts: (payload) => invoke('extract', payload),

  /** Department recommendation with confidence + reasoning. */
  recommendAuthority: (payload) => invoke('recommend', payload),

  /** Improve/translate an existing RTI draft into the selected language. */
  improveDraft: (payload) => invoke('draft', payload),

  /** Analyze a government response and suggest appeal grounds. */
  analyzeResponse: (payload) => invoke('analyze', payload),
};

export default ai;
