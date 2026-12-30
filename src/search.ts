// Finds past requests similar to a query: by embeddings when a model is set, otherwise by shared words.
import { callApi, type LlmConfig } from "./llm.ts";
import type { StoredRequest } from "./store.ts";

const words = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);

function wordScore(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared ? shared / (x.size + y.size - shared) : 0;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na * nb) || 1);
}

export const textOf = (r: StoredRequest) => `${r.title}\n${r.description}`;

export async function embed(config: LlmConfig, text: string): Promise<number[]> {
  const result = await callApi(config, "/embeddings", { model: config.embedModel, input: text });
  return result.data[0].embedding;
}

export async function search(items: StoredRequest[], query: string, config?: LlmConfig) {
  const vector = config?.embedModel ? await embed(config, query) : undefined;
  return items
    .map((r) => ({ r, score: vector && r.embedding ? cosine(vector, r.embedding) : wordScore(query, textOf(r)) }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ r }) => ({ title: r.title, status: r.status, category: r.triage?.category, reply: r.reply }));
}
