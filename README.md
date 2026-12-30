# webhook-relay

A small demo of a webhook integration. It receives a signed customer request, forwards it to a chat tool, and shows the delivery status on a dashboard.

- Verifies an HMAC SHA-256 signature before reading the payload
- Ignores repeated deliveries, so nobody is notified twice
- Retries a failed notification up to three times, then marks it failed
- Escapes customer text on the dashboard
- TypeScript on Node.js with no dependencies

## Run

Needs Node.js 23.6 or later. `NOTIFY_URL` is any endpoint that accepts `{"text": "..."}`, such as a Slack incoming webhook.

```bash
WEBHOOK_SECRET=choose-a-secret NOTIFY_URL=https://example.com/your-webhook npm start
```

In a second terminal, send a sample request:

```bash
WEBHOOK_SECRET=choose-a-secret npm run send
```

Open http://127.0.0.1:3000.

## Test

```bash
npm test
```

## Limits

This is a demo. Requests are stored in a JSON file, a delivery still pending when the server stops is not resumed, and the dashboard has no login, so the server listens on localhost only.
