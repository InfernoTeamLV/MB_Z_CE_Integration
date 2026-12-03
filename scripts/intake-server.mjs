import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createIntakeOutbox } from "../src/intake/outbox.mjs";
import { handleCoachEngineIntake } from "../src/intake/receiver.mjs";
import { dispatchIntake } from "../src/intake/dispatcher.mjs";
import { createMindbodyApi } from "../src/intake/mindbody.mjs";
import { syntheticIntakeEnv, createSyntheticMindbody } from "./intake-mock.mjs";

// No .env loading, inherited credentials or real outbound HTTP. Restarting this
// in-memory harness starts a fresh synthetic lab; hosted storage is PostgreSQL.
globalThis.fetch = async () => {
  throw new Error("External HTTP disabled in synthetic lab");
};
const db = new PGlite();
await db.exec(
  await readFile(
    "netlify/database/migrations/20261202000100_create_intake_jobs.sql",
    "utf8"
  )
);
const store = createIntakeOutbox(db);
const vendor = createSyntheticMindbody();
const quiet = { info() {}, warn() {}, error() {} };
const authCache = {};
const endpoint = "/.netlify/functions/coachengine-intake";

const server = createServer(async (req, res) => {
  try {
    if (req.url === "/__intake-test/status" && req.method === "GET") {
      const { rows } = await db.query(
        "SELECT status, count(*)::int AS count, bool_and(payload IS NULL) AS payload_cleared " +
          "FROM intake_jobs GROUP BY status ORDER BY status"
      );
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store"
      });
      res.end(
        JSON.stringify({
          synthetic: true,
          profileCreations: vendor.state.creations,
          jobs: rows
        })
      );
      return;
    }
    if (req.url !== endpoint) {
      res.writeHead(404).end();
      return;
    }
    const request = new Request("http://127.0.0.1:8890" + endpoint, {
      method: req.method,
      headers: req.headers,
      ...(!["HEAD", "GET"].includes(req.method) ? { body: req, duplex: "half" } : {})
    });
    const response = await handleCoachEngineIntake(request, {
      env: syntheticIntakeEnv,
      getOutbox: () => store,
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
    const result = await dispatchIntake({
      env: syntheticIntakeEnv,
      getOutbox: () => store,
      logger: quiet,
      getApi: () =>
        createMindbodyApi(syntheticIntakeEnv, {
          fetchImpl: vendor.fetch,
          authCache
        })
    });
    if (result.outcome !== "idle")
      console.log("Synthetic intake outcome: " + result.outcome);
  } catch {
    console.error("synthetic_intake_dispatch_failed");
  } finally {
    running = false;
  }
}, 2000);
server.listen(8890, "127.0.0.1", () => {
  console.log("Synthetic intake: http://127.0.0.1:8890" + endpoint);
  console.log("Synthetic status: http://127.0.0.1:8890/__intake-test/status");
});
process.on("SIGINT", () => {
  clearInterval(timer);
  server.close(async () => {
    while (running) await new Promise((resolve) => setTimeout(resolve, 50));
    await db.close();
    process.exit(0);
  });
});
