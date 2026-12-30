import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createApp, sign, type StoredRequest } from "../src/app.ts";

const secret = "test-secret";
const valid = JSON.stringify({ title: "Add export", requester: "Ana" });

async function listen(t: TestContext, server: Server): Promise<string> {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

// A fake chat tool that fails the first `failures` calls.
async function setup(t: TestContext, failures = 0) {
  const received: string[] = [];
  let calls = 0;
  const notifyUrl = await listen(t, createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (++calls <= failures) return void res.writeHead(500).end();
      received.push(JSON.parse(body).text);
      res.end("ok");
    });
  }));
  const dataFile = join(mkdtempSync(join(tmpdir(), "relay-")), "requests.json");
  const url = await listen(t, createApp({ secret, notifyUrl, dataFile, retryDelayMs: 1 }));

  const post = (body: string, id = "d1", signature = sign(secret, body)) =>
    fetch(`${url}/webhooks/requests`, { method: "POST", headers: { "x-signature-256": signature, "x-delivery-id": id }, body });

  async function settled(): Promise<StoredRequest[]> {
    for (;;) {
      const items = (await (await fetch(`${url}/api/requests`)).json()) as StoredRequest[];
      if (items.every((r) => r.status !== "pending")) return items;
      await new Promise((r) => setTimeout(r, 5));
    }
  }
  return { url, post, settled, received };
}

test("accepts a signed webhook and notifies once, even if re-sent", async (t) => {
  const { post, settled, received } = await setup(t);
  assert.equal((await post(valid)).status, 202);
  assert.equal((await post(valid)).status, 200);
  assert.equal((await settled())[0].status, "delivered");
  assert.deepEqual(received, ["New request from Ana: Add export"]);
});

test("rejects a bad signature and bad payloads", async (t) => {
  const { post, settled } = await setup(t);
  assert.equal((await post(valid, "d1", "sha256=wrong")).status, 401);
  assert.equal((await post("not json", "d2")).status, 400);
  assert.equal((await post("null", "d3")).status, 400);
  assert.equal((await post(JSON.stringify({ title: "x" }), "d4")).status, 400);
  assert.deepEqual(await settled(), []);
});

test("retries a failing delivery", async (t) => {
  const { post, settled } = await setup(t, 2);
  await post(valid);
  const [item] = await settled();
  assert.equal(item.status, "delivered");
  assert.equal(item.attempts, 3);
});

test("marks a request failed after three attempts", async (t) => {
  const { post, settled } = await setup(t, 99);
  await post(valid);
  const [item] = await settled();
  assert.equal(item.status, "failed");
  assert.equal(item.attempts, 3);
});

test("escapes customer text on the dashboard", async (t) => {
  const { url, post, settled } = await setup(t);
  await post(JSON.stringify({ title: "<script>alert(1)</script>", requester: "Ana" }));
  await settled();
  const page = await (await fetch(url)).text();
  assert.ok(page.includes("&lt;script&gt;"));
  assert.ok(!page.includes("<script>"));
});
