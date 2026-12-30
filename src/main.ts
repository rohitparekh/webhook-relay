import { createApp } from "./app.ts";

const { WEBHOOK_SECRET, NOTIFY_URL, PORT = "3000", DATA_FILE = "requests.json" } = process.env;

if (!WEBHOOK_SECRET || !NOTIFY_URL) {
  console.error("Set WEBHOOK_SECRET and NOTIFY_URL before starting.");
  process.exit(1);
}

// Listens on localhost only: the dashboard has no login.
createApp({ secret: WEBHOOK_SECRET, notifyUrl: NOTIFY_URL, dataFile: DATA_FILE }).listen(Number(PORT), "127.0.0.1", () => {
  console.log(`Dashboard: http://127.0.0.1:${PORT}`);
});
