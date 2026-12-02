import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { createOutbox } from "../src/outbox.mjs";

export const fixture = JSON.parse(
  readFileSync(new URL("../samples/client-created.json", import.meta.url), "utf8")
);
export const env = {
  MINDBODY_SITE_ID: "12345",
  MINDBODY_WEBHOOK_SIGNATURE_KEY: "unit-test-secret",
  ZAPIER_CATCH_HOOK_URL: "https://hooks.zapier.com/hooks/catch/111/222/",
  WEBHOOK_FORWARDING_ENABLED: "true"
};
export const logger = { info() {}, warn() {}, error() {} };
export function signedRequest(
  event = fixture,
  { signature, key = env.MINDBODY_WEBHOOK_SIGNATURE_KEY, headers = {} } = {}
) {
  const body =
    typeof event === "string" || event instanceof Uint8Array
      ? event
      : JSON.stringify(event);
  const signed =
    signature ?? `sha256=${createHmac("sha256", key).update(body).digest("base64")}`;
  return new Request("http://localhost/.netlify/functions/mindbody-webhook", {
    method: "POST",
    body,
    headers: {
      "Content-Type": "application/json",
      "X-Mindbody-Signature": signed,
      ...headers
    }
  });
}
export async function database() {
  const db = new PGlite();
  await db.exec(
    readFileSync(
      new URL(
        "../netlify/database/migrations/20261130000100_create_relay_outbox.sql",
        import.meta.url
      ),
      "utf8"
    )
  );
  return { db, store: createOutbox(db) };
}
