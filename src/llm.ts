// Minimal client for any OpenAI-compatible API, such as OpenAI or a local Ollama.
export interface LlmConfig {
  baseUrl: string;
  model: string;
  apiKey?: string;
  embedModel?: string;
}

export async function callApi(config: LlmConfig, path: string, body: unknown): Promise<any> {
  const response = await fetch(config.baseUrl.replace(/\/$/, "") + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`Model API returned ${response.status}`);
  return response.json();
}
