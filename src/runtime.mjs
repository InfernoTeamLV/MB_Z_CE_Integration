import { getConnectionString } from "@netlify/database";
import pg from "pg";
import { createOutbox } from "./outbox.mjs";

let store;

export function environment(context) {
  const read = (name) => globalThis.Netlify?.env.get(name) ?? process.env[name];
  return {
    MINDBODY_SITE_ID: read("MINDBODY_SITE_ID"),
    MINDBODY_WEBHOOK_SIGNATURE_KEY: read("MINDBODY_WEBHOOK_SIGNATURE_KEY"),
    ZAPIER_CATCH_HOOK_URL: read("ZAPIER_CATCH_HOOK_URL"),
    WEBHOOK_FORWARDING_ENABLED:
      context?.deploy?.context === "production"
        ? read("WEBHOOK_FORWARDING_ENABLED")
        : "false"
  };
}

export function outbox() {
  if (!store) {
    const pool = new pg.Pool({
      connectionString: getConnectionString(),
      max: 2,
      connectionTimeoutMillis: 1500,
      statement_timeout: 1500,
      query_timeout: 2000,
      idleTimeoutMillis: 1000
    });
    // Driver errors can contain connection strings and SQL values.
    pool.on("error", () => console.error("relay_database_connection_error"));
    store = createOutbox(pool);
  }
  return store;
}
