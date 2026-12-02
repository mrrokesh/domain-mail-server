export type LlmAdapter = 'llm' | 'stub';

export function llmConfigured(): boolean {
  const key = process.env.LLM_API_KEY?.trim() ?? '';
  return key.length > 0 && !key.includes('CHANGE_ME');
}

export function llmAdapter(): LlmAdapter {
  return llmConfigured() ? 'llm' : 'stub';
}

export async function llmComplete(prompt: string, mode: 'write' | 'summarize'): Promise<string> {
  if (!llmConfigured()) {
    const clip = prompt.trim().replace(/\s+/g, ' ').slice(0, 180);
    return mode === 'write' ? `Draft: ${clip}` : `Summary: ${clip}`;
  }
  const base = (process.env.LLM_API_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = process.env.LLM_MODEL?.trim() || 'gpt-4o-mini';
  const system =
    mode === 'write'
      ? 'You draft concise professional email text. Return only the draft body.'
      : 'You summarize email or notes in 2-4 short sentences. Return only the summary.';
  const response = await fetch(`${base}/chat/completions`, {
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
  });
  if (!response.ok) {
    const clip = prompt.trim().replace(/\s+/g, ' ').slice(0, 180);
    return mode === 'write' ? `Draft: ${clip}` : `Summary: ${clip}`;
  }
  const json = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) {
    const clip = prompt.trim().replace(/\s+/g, ' ').slice(0, 180);
    return mode === 'write' ? `Draft: ${clip}` : `Summary: ${clip}`;
  }
  return text;
}
