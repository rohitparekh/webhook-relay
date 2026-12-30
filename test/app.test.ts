import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createApp, sign } from "../src/app.ts";
import type { StoredRequest } from "../src/store.ts";

const secret = "test-secret";
const valid = JSON.stringify({ title: "Add export", requester: "Ana", description: "CSV invoices" });
const draft = { category: "feature", priority: "medium", reply: "Thanks, we are looking at it.", nextSteps: "Scope the export." };
const tempFile = () => join(mkdtempSync(join(tmpdir(), "relay-")), "requests.json");

async function listen(t: TestContext, server: Server): Promise<string> {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const json = (handler: (body: any) => [number, unknown]) =>
  createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const [code, out] = handler(JSON.parse(body));
      res.writeHead(code).end(JSON.stringify(out));
    });
  });

// A fake model: searches first, then submits the draft.
function fakeModel(seen: any[]) {
  return json((body) => {
    seen.push(body);
    const searched = body.messages.some((m: any) => m.role === "tool");
    const [name, args] = searched ? ["submit_triage", draft] : ["search_requests", { query: "export" }];
    const call = { id: `c${seen.length}`, type: "function", function: { name, arguments: JSON.stringify(args) } };
    return [200, { choices: [{ message: { role: "assistant", content: null, tool_calls: [call] } }] }];
  });
}

// `failures` makes the fake chat tool fail that many times first.
async function setup(t: TestContext, { failures = 0, model = true } = {}) {
  const received: string[] = [];
  const modelCalls: any[] = [];
  let calls = 0;
  const notifyUrl = await listen(t, json((body) => {
    if (++calls <= failures) return [500, {}];
    received.push(body.text);
    return [200, {}];
  }));
  const llm = model ? { baseUrl: await listen(t, fakeModel(modelCalls)), model: "fake" } : undefined;
  const url = await listen(t, createApp({ secret, notifyUrl, llm, dataFile: tempFile(), retryDelayMs: 1 }));

  const post = (body: string, id = "d1", signature = sign(secret, body)) =>
    fetch(`${url}/webhooks/requests`, { method: "POST", headers: { "x-signature-256": signature, "x-delivery-id": id }, body });
  const decide = (action: string, reply = draft.reply, headers: Record<string, string> = {}) =>
    fetch(`${url}/requests/d1/${action}`, { method: "POST", headers, body: new URLSearchParams({ reply }), redirect: "manual" });

  async function until(status: string): Promise<StoredRequest> {
    for (let i = 0; i < 400; i++) {
      const [item] = (await (await fetch(`${url}/api/requests`)).json()) as StoredRequest[];
      if (item?.status === status) return item;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error(`Never reached ${status}`);
  }
  return { url, post, decide, until, received, modelCalls };
}

test("the agent searches, drafts, and sends nothing until approved", async (t) => {
  const { post, decide, until, received, modelCalls } = await setup(t);
  assert.equal((await post(valid)).status, 202);
  const item = await until("review");
  assert.deepEqual(item.triage, draft);
  assert.equal(modelCalls.length, 2);
  assert.deepEqual(received, []);

  assert.equal((await decide("approve", "Edited reply")).status, 303);
  await until("delivered");
  assert.deepEqual(received, ['Reply to Ana about "Add export": Edited reply']);
  assert.equal((await decide("approve")).status, 409);
});

test("a rejected draft is never sent", async (t) => {
  const { post, decide, until, received } = await setup(t);
  await post(valid);
  await until("review");
  await decide("reject");
  await until("rejected");
  assert.deepEqual(received, []);
});

test("without a model a person can still reply", async (t) => {
  const { post, decide, until, received } = await setup(t, { model: false });
  await post(valid);
  assert.equal((await until("review")).triageError, "No model configured");
  await decide("approve", "Manual reply");
  await until("delivered");
  assert.equal(received.length, 1);
});

test("rejects bad signatures, bad payloads and duplicates", async (t) => {
  const { post } = await setup(t);
  assert.equal((await post(valid, "d1", "sha256=wrong")).status, 401);
  assert.equal((await post("not json", "d2")).status, 400);
  assert.equal((await post(JSON.stringify({ title: "x" }), "d3")).status, 400);
  assert.equal((await post(valid, "d4")).status, 202);
  assert.equal((await post(valid, "d4")).status, 200);
});

test("retries delivery, then marks it failed", async (t) => {
  const { post, decide, until } = await setup(t, { failures: 99 });
  await post(valid);
  await until("review");
  await decide("approve");
  assert.equal((await until("failed")).attempts, 3);
});

test("blocks other websites and host names, and escapes customer text", async (t) => {
  const { url, post, decide, until } = await setup(t);
  await post(JSON.stringify({ title: "<script>alert(1)</script>", requester: "Ana" }));
  await until("review");
  assert.equal((await decide("approve", "x", { origin: "https://evil.example" })).status, 403);
  const rebound = await new Promise<number | undefined>((done) =>
    request(url, { headers: { host: "evil.example" } }, (res) => done(res.resume().statusCode)).end());
  assert.equal(rebound, 403);
  const page = await (await fetch(url)).text();
  assert.ok(page.includes("&lt;script&gt;") && !page.includes("<script>"));
});

test("the MCP server lists tools and searches requests", async (t) => {
  const dataFile = tempFile();
  writeFileSync(dataFile, JSON.stringify([{ id: "1", title: "Export invoices", requester: "Ana", description: "", status: "review" }]));
  const child = spawn(process.execPath, ["src/mcp.ts"], { env: { ...process.env, DATA_FILE: dataFile }, stdio: ["pipe", "pipe", "ignore"] });
  t.after(() => child.kill());
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  for (const [id, method, params] of [
    [1, "initialize", {}],
    [2, "tools/list", {}],
    [3, "tools/call", { name: "search_requests", arguments: { query: "invoices" } }],
  ]) child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  child.stdin.end();
  await new Promise((r) => child.on("close", r));
  const replies = out.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(replies[0].result.serverInfo.name, "webhook-relay");
  assert.equal(replies[1].result.tools.length, 2);
  assert.match(replies[2].result.content[0].text, /Export invoices/);
});
