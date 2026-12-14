// ============================================================================
// UPSHIFT PLATFORM: Unified LLM Client (Primary: Groq | Fallback: Gemini)
// ============================================================================

export interface LlmCompletionResult<T> {
  data: T;
  providerUsed: 'groq' | 'gemini' | 'rules_fallback';
  modelUsed: string;
  latencyMs: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function parseRetryAfterMs(res: Response, fallbackMs = 1800): number {
  const header = res.headers.get('retry-after');
  if (!header) return fallbackMs;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(Math.max(Math.round(seconds * 1000), 600), 4000);
  }
  return fallbackMs;
}

export class LlmClient {
  private groqCooldownUntil = 0;
  private geminiCooldownUntil = 0;

  private getGroqConfig() {
    return {
      apiKey: process.env.GROQ_API_KEY || '',
      model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
    };
  }

  private getGeminiConfig() {
    return {
      apiKey: process.env.GEMINI_API_KEY || '',
      model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
    };
  }

  /**
   * Generates structured JSON from the primary provider (Groq) with 429/503 retry backoff
   * and automatic fallback to Gemini if Groq encounters rate-limiting, errors, or missing key.
   */
  async generateStructuredJson<T>(
    systemPrompt: string,
    userPrompt: string
  ): Promise<LlmCompletionResult<T> | null> {
    const startTime = Date.now();
    const groq = this.getGroqConfig();
    const gemini = this.getGeminiConfig();

    // 1. Try Primary: Groq Cloud (with single 429/503 retry)
    if (groq.apiKey.trim() && Date.now() >= this.groqCooldownUntil) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${groq.apiKey.trim()}`,
            },
            body: JSON.stringify({
              model: groq.model,
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
              ],
              temperature: 0.1,
            }),
            signal: AbortSignal.timeout(25000),
          });

          if (groqRes.ok) {
            const payload = await groqRes.json();
            const rawText = payload.choices?.[0]?.message?.content;
            if (rawText) {
              const parsed = JSON.parse(rawText) as T;
              return {
                data: parsed,
                providerUsed: 'groq',
                modelUsed: groq.model,
                latencyMs: Date.now() - startTime,
              };
            }
            break;
          }

          if ((groqRes.status === 429 || groqRes.status === 503) && attempt === 0) {
            const waitMs = parseRetryAfterMs(groqRes, 1800);
            console.warn(`[Groq Primary] Status ${groqRes.status}. Retrying in ${waitMs}ms...`);
            await sleep(waitMs);
            continue;
          }

          if (groqRes.status === 429) {
            this.groqCooldownUntil = Date.now() + 15000;
          }
          console.warn(`[Groq Primary Failed] Status ${groqRes.status}. Engaging Gemini fallback...`);
          break;
        } catch (err: unknown) {
          console.warn('[Groq Primary Exception]. Engaging Gemini fallback:', err instanceof Error ? err.message : err);
          break;
        }
      }
    }

    // 2. Try Fallback: Google Gemini (with single 429/503 retry)
    if (gemini.apiKey.trim() && Date.now() >= this.geminiCooldownUntil) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${gemini.model}:generateContent?key=${gemini.apiKey.trim()}`;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const geminiRes = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: `${systemPrompt}\n\nStrict JSON Format required.\n\n${userPrompt}` },
                  ],
                },
              ],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.1,
              },
            }),
            signal: AbortSignal.timeout(25000),
          });

          if (geminiRes.ok) {
            const payload = await geminiRes.json();
            const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
            if (rawText) {
              const parsed = JSON.parse(rawText) as T;
              return {
                data: parsed,
                providerUsed: 'gemini',
                modelUsed: gemini.model,
                latencyMs: Date.now() - startTime,
              };
            }
            break;
          }

          if ((geminiRes.status === 429 || geminiRes.status === 503) && attempt === 0) {
            const waitMs = parseRetryAfterMs(geminiRes, 2000);
            console.warn(`[Gemini Fallback] Status ${geminiRes.status}. Retrying in ${waitMs}ms...`);
            await sleep(waitMs);
            continue;
          }

          if (geminiRes.status === 429) {
            this.geminiCooldownUntil = Date.now() + 15000;
          }
          console.warn(`[Gemini Fallback Failed] Status ${geminiRes.status}.`);
          break;
        } catch (err: unknown) {
          console.warn('[Gemini Fallback Exception]:', err instanceof Error ? err.message : err);
          break;
        }
      }
    }

    return null;
  }
}

export const llmClient = new LlmClient();
