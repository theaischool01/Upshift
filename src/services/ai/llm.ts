// ============================================================================
// UPSHIFT PLATFORM: Unified LLM Client (Primary: Groq | Fallback: Gemini)
// ============================================================================

export interface LlmCompletionResult<T> {
  data: T;
  providerUsed: 'groq' | 'gemini' | 'rules_fallback';
  modelUsed: string;
  latencyMs: number;
}

export class LlmClient {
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
   * Generates structured JSON from the primary provider (Groq) with automatic
   * fallback to Gemini if Groq encounters rate-limiting (429), errors, or missing key.
   */
  async generateStructuredJson<T>(
    systemPrompt: string,
    userPrompt: string
  ): Promise<LlmCompletionResult<T> | null> {
    const startTime = Date.now();
    const groq = this.getGroqConfig();
    const gemini = this.getGeminiConfig();

    // 1. Try Primary: Groq Cloud
    if (groq.apiKey.trim()) {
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
        } else {
          console.warn(`[Groq Primary Failed] Status ${groqRes.status}. Engaging Gemini fallback...`);
        }
      } catch (err: unknown) {
        console.warn('[Groq Primary Exception]. Engaging Gemini fallback:', err instanceof Error ? err.message : err);
      }
    }

    // 2. Try Fallback: Google Gemini
    if (gemini.apiKey.trim()) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${gemini.model}:generateContent?key=${gemini.apiKey.trim()}`;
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
        } else {
          console.warn(`[Gemini Fallback Failed] Status ${geminiRes.status}.`);
        }
      } catch (err: unknown) {
        console.warn('[Gemini Fallback Exception]:', err instanceof Error ? err.message : err);
      }
    }

    return null;
  }
}

export const llmClient = new LlmClient();
