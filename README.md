# webhook-relay

A demo that turns a customer request into a reviewed reply.

1. A signed webhook delivers the request.
2. An AI agent searches past requests with a tool, then drafts a category, priority, reply and next steps.
3. A person edits, approves or rejects the draft on a dashboard. Nothing is sent without approval.
4. The approved reply goes to a chat tool, with retries.
5. A read-only MCP server lets an AI assistant list and search requests.

TypeScript on Node.js 23.6 or later, with no dependencies.

## Run

`NOTIFY_URL` is any endpoint that accepts `{"text": "..."}`, such as a Slack incoming webhook.

```bash
WEBHOOK_SECRET=choose-a-secret NOTIFY_URL=https://example.com/your-webhook npm start
```

Send a sample request from a second terminal:

```bash
WEBHOOK_SECRET=choose-a-secret npm run send
```

Open http://127.0.0.1:3000.

## AI triage

Set these before `npm start`. Any OpenAI-compatible API with tool calling should work, such as OpenAI or a local Ollama.

| Variable | Purpose |
|---|---|
| `LLM_BASE_URL` | For example `https://api.openai.com/v1` or `http://127.0.0.1:11434/v1` |
| `LLM_MODEL` | A model that supports tool calling |
| `LLM_API_KEY` | Not needed for Ollama |
| `LLM_EMBED_MODEL` | Optional: finds similar requests with embeddings instead of shared words |

Without them, the dashboard still works and a person writes the reply.

## MCP server

Add it to an MCP client such as Claude Desktop, using the full path to the file:

```json
{ "mcpServers": { "webhook-relay": { "command": "node", "args": ["/full/path/to/webhook-relay/src/mcp.ts"] } } }
```

## Test

```bash
npm test
```

The tests use a fake model, so they need no API key.

## Limits

This is a demo. Requests are stored in a JSON file and the dashboard has no login, so the server listens on localhost only. The MCP server is a minimal hand-written one and searches by shared words. Customer text is sent to whichever model you configure.
