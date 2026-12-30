// A small read-only MCP server over stdio, so an AI assistant can look up requests.
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { search } from "./search.ts";
import { load } from "./store.ts";

const dataFile = process.env.DATA_FILE ?? fileURLToPath(new URL("../requests.json", import.meta.url));

const TOOLS = [
  { name: "list_requests", description: "List customer requests and their status.", inputSchema: { type: "object", properties: {} } },
  {
    name: "search_requests",
    description: "Find requests similar to a query.",
    inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  },
];

async function handle(method: string, params: any): Promise<unknown> {
  if (method === "initialize") {
    return { protocolVersion: params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "webhook-relay", version: "1.0.0" } };
  }
  if (method === "ping") return {};
  if (method === "tools/list") return { tools: TOOLS };
  if (method === "tools/call") {
    const items = load(dataFile);
    let result: unknown;
    if (params?.name === "list_requests") {
      result = items.map((r) => ({ title: r.title, requester: r.requester, status: r.status, priority: r.triage?.priority }));
    } else if (params?.name === "search_requests" && typeof params.arguments?.query === "string") {
      result = await search(items, params.arguments.query);
    } else {
      return { content: [{ type: "text", text: "Unknown tool or missing query" }], isError: true };
    }
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  }
  return undefined;
}

for await (const line of createInterface({ input: process.stdin })) {
  let message: any;
  try {
    message = JSON.parse(line);
  } catch {
    continue;
  }
  if (message?.id === undefined) continue; // Notifications need no answer.
  const reply = await handle(message.method, message.params)
    .then((result) => (result === undefined ? { error: { code: -32601, message: "Method not found" } } : { result }))
    .catch((error) => ({ error: { code: -32603, message: (error as Error).message } }));
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, ...reply }) + "\n");
}
