// Sends one signed sample webhook to a running server.
import { randomUUID } from "node:crypto";
import { sign } from "./app.ts";

const { WEBHOOK_SECRET, PORT = "3000" } = process.env;
if (!WEBHOOK_SECRET) {
  console.error("Set WEBHOOK_SECRET to the same value the server uses.");
  process.exit(1);
}

const body = JSON.stringify({
  title: process.argv[2] ?? "Export invoices to CSV",
  requester: "Sample Customer",
  description: "We need to download our monthly invoices for our accountant.",
});
const response = await fetch(`http://127.0.0.1:${PORT}/webhooks/requests`, {
  method: "POST",
  headers: { "x-signature-256": sign(WEBHOOK_SECRET, body), "x-delivery-id": randomUUID() },
  body,
});
console.log(response.status, await response.text());
