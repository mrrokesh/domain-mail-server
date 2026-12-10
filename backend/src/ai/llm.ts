export type LlmAdapter = 'llm' | 'stub';

/**
 * The AI adapter sends the user's text to the provider at LLM_API_URL. Both
 * the URL and the key must be set on purpose (no default provider), so mail
 * text never leaves for an outside service, or another country, by accident.
 */
export function llmConfigured(): boolean {
  const key = process.env.LLM_API_KEY?.trim() ?? '';
  const url = process.env.LLM_API_URL?.trim() ?? '';
  return key.length > 0 && !key.includes('CHANGE_ME') && url.startsWith('https://');
}

function fallback(prompt: string, mode: 'write' | 'summarize'): string {
  const clip = prompt.trim().replace(/\s+/g, ' ').slice(0, 180);
  return mode === 'write' ? `Draft: ${clip}` : `Summary: ${clip}`;
}

export function llmAdapter(): LlmAdapter {
  return llmConfigured() ? 'llm' : 'stub';
}

export async function llmComplete(prompt: string, mode: 'write' | 'summarize'): Promise<string> {
  if (!llmConfigured()) return fallback(prompt, mode);
  const base = (process.env.LLM_API_URL ?? '').trim().replace(/\/$/, '');
  const model = process.env.LLM_MODEL?.trim() || 'gpt-4o-mini';
  const system =
    mode === 'write'
      ? 'You draft concise professional email text. Return only the draft body.'
      : 'You summarize email or notes in 2-4 short sentences. Return only the summary.';
  let response: Response;
  try {
    response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${process.env.LLM_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt.slice(0, 8000) },
        ],
        temperature: 0.4,
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    // Provider down or too slow: answer with the local fallback instead of hanging.
    return fallback(prompt, mode);
  }
  if (!response.ok) return fallback(prompt, mode);
  const json = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) return fallback(prompt, mode);
  return text;
}
