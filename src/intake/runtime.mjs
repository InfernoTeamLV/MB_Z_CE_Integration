import { getConnectionString } from "@netlify/database";
import pg from "pg";
import { createIntakeOutbox } from "./outbox.mjs";

let store;

export function intakeEnvironment(context) {
  const read = (key) => globalThis.Netlify?.env?.get(key) ?? process.env[key];
  return {
    MINDBODY_SITE_ID: read("MINDBODY_SITE_ID"),
    MINDBODY_API_KEY: read("MINDBODY_API_KEY"),
    MINDBODY_STAFF_USERNAME: read("MINDBODY_STAFF_USERNAME"),
    MINDBODY_STAFF_PASSWORD: read("MINDBODY_STAFF_PASSWORD"),
    COACHENGINE_INTAKE_SECRET: read("COACHENGINE_INTAKE_SECRET"),
    COACHENGINE_LOCATION_ID: read("COACHENGINE_LOCATION_ID"),
    COACHENGINE_INTAKE_FORM_ID: read("COACHENGINE_INTAKE_FORM_ID"),
    MINDBODY_CLIENT_CREATION_ENABLED:
      context?.deploy?.context === "production"
        ? read("MINDBODY_CLIENT_CREATION_ENABLED")
        : "false"
  };
}

export function intakeOutbox() {
  if (!store) {
    const pool = new pg.Pool({
      connectionString: getConnectionString(),
      max: 2,
      connectionTimeoutMillis: 1500,
      statement_timeout: 1500,
      query_timeout: 2000,
      idleTimeoutMillis: 1000
    });
    pool.on("error", () => console.error("intake_database_connection_error"));
    store = createIntakeOutbox(pool);
  }
  return store;
}
