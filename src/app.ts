import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

export type Status = "pending" | "delivered" | "failed";

export interface StoredRequest {
  id: string;
  title: string;
  requester: string;
  receivedAt: string;
  status: Status;
  attempts: number;
}

export interface Options {
  secret: string;
  notifyUrl: string;
  dataFile: string;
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

function escapeHtml(text: string): string {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return text.replace(/[&<>"']/g, (c) => entities[c]);
}

function renderDashboard(items: StoredRequest[]): string {
  const rows = items
    .map((r) => `<tr><td>${escapeHtml(r.title)}</td><td>${escapeHtml(r.requester)}</td><td>${r.status}</td><td>${r.attempts}</td><td>${r.receivedAt}</td></tr>`)
    .join("");
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>Webhook relay</title>
<style>body{font-family:system-ui;margin:2rem}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:.4rem .8rem;text-align:left}</style>
<h1>Requests</h1><table><tr><th>Title</th><th>Requester</th><th>Status</th><th>Attempts</th><th>Received</th></tr>${rows}</table>`;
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

export function createApp({ secret, notifyUrl, dataFile, retryDelayMs = 1000 }: Options) {
  const items: StoredRequest[] = existsSync(dataFile) ? JSON.parse(readFileSync(dataFile, "utf8")) : [];
  const save = () => writeFileSync(dataFile, JSON.stringify(items, null, 2));

  // Retries with a growing delay, then marks the request as failed.
  async function forward(item: StoredRequest): Promise<void> {
    while (item.attempts < MAX_ATTEMPTS) {
      item.attempts++;
      try {
        const response = await fetch(notifyUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text: `New request from ${item.requester}: ${item.title}` }),
          signal: AbortSignal.timeout(5000),
        });
        if (response.ok) {
          item.status = "delivered";
          save();
          return;
        }
      } catch {
        // A network error is retried like a non-2xx response.
      }
      save();
      if (item.attempts < MAX_ATTEMPTS) await new Promise((r) => setTimeout(r, retryDelayMs * item.attempts));
    }
    item.status = "failed";
    save();
  }

  async function receive(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req);
    if (body === null) return send(res, 413, { error: "Body too large" });

    if (!isValidSignature(secret, body, String(req.headers["x-signature-256"] ?? ""))) {
      return send(res, 401, { error: "Invalid signature" });
    }

    const id = String(req.headers["x-delivery-id"] ?? "");
    if (!id) return send(res, 400, { error: "Missing x-delivery-id header" });
    // Senders retry webhooks, so a repeated delivery must not notify twice.
    if (items.some((r) => r.id === id)) return send(res, 200, { duplicate: true });

    let payload: { title?: unknown; requester?: unknown };
    try {
      payload = JSON.parse(body) ?? {};
    } catch {
      return send(res, 400, { error: "Body is not valid JSON" });
    }
    const { title, requester } = payload;
    if (typeof title !== "string" || !title || typeof requester !== "string" || !requester) {
      return send(res, 400, { error: "title and requester are required strings" });
    }

    const item: StoredRequest = { id, title, requester, receivedAt: new Date().toISOString(), status: "pending", attempts: 0 };
    items.unshift(item);
    save();
    send(res, 202, { accepted: true });
    void forward(item);
  }

  return createServer((req, res) => {
    const route = `${req.method} ${req.url}`;
    if (route === "POST /webhooks/requests") {
      receive(req, res).catch((error) => {
        console.error(error);
        if (!res.headersSent) send(res, 500, { error: "Internal error" });
      });
    } else if (route === "GET /api/requests") {
      send(res, 200, items);
    } else if (route === "GET /") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(renderDashboard(items));
    } else {
      send(res, 404, { error: "Not found" });
    }
  });
}
