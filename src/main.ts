import { createApp } from "./app.ts";

const { WEBHOOK_SECRET, NOTIFY_URL, PORT = "3000", DATA_FILE = "requests.json" } = process.env;
const { LLM_BASE_URL, LLM_MODEL, LLM_API_KEY, LLM_EMBED_MODEL } = process.env;

if (!WEBHOOK_SECRET || !NOTIFY_URL) {
  console.error("Set WEBHOOK_SECRET and NOTIFY_URL before starting.");
  process.exit(1);
}

const llm = LLM_BASE_URL && LLM_MODEL ? { baseUrl: LLM_BASE_URL, model: LLM_MODEL, apiKey: LLM_API_KEY, embedModel: LLM_EMBED_MODEL } : undefined;

// Listens on localhost only: the dashboard has no login.
createApp({ secret: WEBHOOK_SECRET, notifyUrl: NOTIFY_URL, dataFile: DATA_FILE, llm }).listen(Number(PORT), "127.0.0.1", () => {
  console.log(`Dashboard: http://127.0.0.1:${PORT}`);
  console.log(llm ? `AI triage: ${llm.model}` : "AI triage is off: set LLM_BASE_URL and LLM_MODEL.");
});
