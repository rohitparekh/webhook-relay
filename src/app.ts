import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { triage } from "./agent.ts";
import { renderDashboard } from "./dashboard.ts";
import type { LlmConfig } from "./llm.ts";
import { embed, textOf } from "./search.ts";
import { load, save, type StoredRequest } from "./store.ts";

export interface Options {
  secret: string;
  notifyUrl: string;
  dataFile: string;
  llm?: LlmConfig;
  retryDelayMs?: number;
}

const MAX_BODY_BYTES = 64 * 1024;
const MAX_ATTEMPTS = 3;

export function sign(secret: string, body: string): string {
  return "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
}

function isValidSignature(secret: string, body: string, given: string): boolean {
  const expected = Buffer.from(sign(secret, body));
  const actual = Buffer.from(given);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  return size > MAX_BODY_BYTES ? null : Buffer.concat(chunks).toString("utf8");
}

function send(res: ServerResponse, code: number, body: unknown): void {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

export function createApp({ secret, notifyUrl, dataFile, llm, retryDelayMs = 1000 }: Options) {
  const items = load(dataFile);
  const persist = () => save(dataFile, items);

  // A restart loses work in progress, so hand those requests back to a person.
  for (const item of items) {
    if (item.status === "triaging") item.status = "review";
    if (item.status === "sending") item.status = "failed";
  }

  async function runTriage(item: StoredRequest): Promise<void> {
    try {
      if (!llm) throw new Error("No model configured");
      if (llm.embedModel) item.embedding = await embed(llm, textOf(item));
      item.triage = await triage(llm, item, items.filter((r) => r !== item));
    } catch (error) {
      item.triageError = (error as Error).message;
    }
    item.status = "review";
    persist();
  }

  // Retries with a growing delay, then marks the request as failed.
  async function deliver(item: StoredRequest): Promise<void> {
    while (item.attempts < MAX_ATTEMPTS) {
      item.attempts++;
      try {
        const response = await fetch(notifyUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text: `Reply to ${item.requester} about "${item.title}": ${item.reply}` }),
          signal: AbortSignal.timeout(5000),
        });
        if (response.ok) {
          item.status = "delivered";
          persist();
          return;
        }
      } catch {
        // A network error is retried like a non-2xx response.
      }
      persist();
      if (item.attempts < MAX_ATTEMPTS) await new Promise((r) => setTimeout(r, retryDelayMs * item.attempts));
    }
    item.status = "failed";
    persist();
  }

  async function receive(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req);
    if (body === null) return send(res, 413, { error: "Body too large" });

    if (!isValidSignature(secret, body, String(req.headers["x-signature-256"] ?? ""))) {
      return send(res, 401, { error: "Invalid signature" });
    }

    const id = String(req.headers["x-delivery-id"] ?? "");
    if (!id) return send(res, 400, { error: "Missing x-delivery-id header" });
    // Senders retry webhooks, so a repeated delivery must not create a second request.
    if (items.some((r) => r.id === id)) return send(res, 200, { duplicate: true });

    let payload: { title?: unknown; requester?: unknown; description?: unknown };
    try {
      payload = JSON.parse(body) ?? {};
    } catch {
      return send(res, 400, { error: "Body is not valid JSON" });
    }
    const { title, requester, description = "" } = payload;
    if (typeof title !== "string" || !title || typeof requester !== "string" || !requester || typeof description !== "string") {
      return send(res, 400, { error: "title and requester are required strings" });
    }

    const item: StoredRequest = { id, title, requester, description, receivedAt: new Date().toISOString(), status: "triaging", attempts: 0 };
    items.unshift(item);
    persist();
    send(res, 202, { accepted: true });
    void runTriage(item);
  }

  async function decide(req: IncomingMessage, res: ServerResponse, id: string, action: string): Promise<void> {
    // Another website open in the same browser must not be able to approve a reply.
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}`) return send(res, 403, { error: "Cross-origin request" });

    const form = new URLSearchParams((await readBody(req)) ?? "");
    const item = items.find((r) => encodeURIComponent(r.id) === id);
    if (!item) return send(res, 404, { error: "Not found" });
    if (item.status !== "review" && item.status !== "failed") return send(res, 409, { error: `Request is ${item.status}` });

    if (action === "reject") {
      item.status = "rejected";
    } else {
      const reply = form.get("reply")?.trim();
      if (!reply) return send(res, 400, { error: "Reply is empty" });
      Object.assign(item, { reply, status: "sending", attempts: 0 });
      void deliver(item);
    }
    persist();
    res.writeHead(303, { location: "/" });
    res.end();
  }

  return createServer((req, res) => {
    // Refuse other host names, which blocks DNS rebinding against a local server.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? "")) return send(res, 403, { error: "Unknown host" });

    const fail = (error: unknown) => {
      console.error(error);
      if (!res.headersSent) send(res, 500, { error: "Internal error" });
    };
    const route = `${req.method} ${req.url}`;
    const decision = route.match(/^POST \/requests\/([^/]+)\/(approve|reject)$/);

    if (route === "POST /webhooks/requests") {
      receive(req, res).catch(fail);
    } else if (decision) {
      decide(req, res, decision[1], decision[2]).catch(fail);
    } else if (route === "GET /api/requests") {
      send(res, 200, items.map(({ embedding, ...rest }) => rest));
    } else if (route === "GET /") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(renderDashboard(items));
    } else {
      send(res, 404, { error: "Not found" });
    }
  });
}
