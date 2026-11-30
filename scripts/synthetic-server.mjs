import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createOutbox } from "../src/outbox.mjs";
import { handleMindbodyWebhook } from "../src/relay.mjs";
import { dispatch } from "../src/dispatcher.mjs";

// Entirely local: no environment files, Netlify login, or external HTTP delivery.
// Fixed fake configuration matches .env.example and the synthetic fixture.
const env = {
  MINDBODY_SITE_ID: "12345",
  MINDBODY_WEBHOOK_SIGNATURE_KEY: "local-testing-key-replace-me",
  ZAPIER_CATCH_HOOK_URL: "https://hooks.zapier.com/hooks/catch/111/222/",
  WEBHOOK_FORWARDING_ENABLED: "true"
};
const db = new PGlite(".local/synthetic-db");
const existing = await db.query("SELECT to_regclass('public.relay_events') AS name");
if (!existing.rows[0].name)
  await db.exec(
    await readFile(
      "netlify/database/migrations/20261130000100_create_relay_outbox.sql",
      "utf8"
    )
  );
const getOutbox = () => createOutbox(db);
const quiet = { info() {}, warn() {}, error() {} };
const server = createServer(async (req, res) => {
  try {
    if (req.url !== "/.netlify/functions/mindbody-webhook") {
      res.writeHead(404).end();
      return;
    }
    const request = new Request(`http://127.0.0.1:8889${req.url}`, {
      method: req.method,
      headers: req.headers,
      ...(!["HEAD", "GET"].includes(req.method) ? { body: req, duplex: "half" } : {})
    });
    const response = await handleMindbodyWebhook(request, {
      env,
      getOutbox,
      logger: quiet
    });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
  } catch {
    res.writeHead(500).end("Synthetic harness error");
  }
});
let running = false;
const timer = setInterval(async () => {
  if (running) return;
  running = true;
  try {
    const result = await dispatch({
      env,
      getOutbox,
      logger: quiet,
      fetchImpl: async () => new Response(null, { status: 200 })
    });
    if (result.delivered)
      console.log(
        `Synthetic sink accepted ${result.delivered} event(s); no network delivery.`
      );
  } catch {
    console.error("synthetic_dispatch_failed");
  } finally {
    running = false;
  }
}, 2000);
server.listen(8889, "127.0.0.1", () =>
  console.log(
    "Synthetic receiver: http://127.0.0.1:8889/.netlify/functions/mindbody-webhook (mock delivery only)"
  )
);
process.on("SIGINT", () => {
  clearInterval(timer);
  server.close(async () => {
    await db.close();
    process.exit(0);
  });
});
