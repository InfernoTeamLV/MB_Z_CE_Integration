import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { handleMindbodyWebhook } from "../netlify/functions/mindbody-webhook.mjs";

const fixture = readFileSync("samples/client-created.json", "utf8");
const logger = { info() {}, warn() {}, error() {} };
const sampleEnv = {
  MINDBODY_SITE_ID: "12345",
  MINDBODY_WEBHOOK_SIGNATURE_KEY: "unit-test-secret",
  ZAPIER_CATCH_HOOK_URL: "https://hooks.zapier.com/hooks/catch/111/222/",
  FORWARD_TO_ZAPIER: "false"
};

function signedRequest({ body = fixture, key = sampleEnv.MINDBODY_WEBHOOK_SIGNATURE_KEY, signature, method = "POST" } = {}) {
  const actualSignature = signature ?? `sha256=${createHmac("sha256", key).update(body, "utf8").digest("base64")}`;
  return new Request("http://localhost/.netlify/functions/mindbody-webhook", {
    method,
    headers: { "Content-Type": "application/json", "X-Mindbody-Signature": actualSignature },
    ...(method !== "HEAD" ? { body } : {})
  });
}

const call = (request, env = sampleEnv, fetchImpl = async () => new Response(null, { status: 200 })) =>
  handleMindbodyWebhook(request, { env, fetchImpl, logger });

test("HEAD health check is 200 without credentials", async () => {
  const response = await call(new Request("http://localhost/test", { method: "HEAD" }), {});
  assert.equal(response.status, 200);
});

test("GET is rejected with 405", async () => {
  const response = await call(new Request("http://localhost/test", { method: "GET" }));
  assert.equal(response.status, 405);
});

test("POST with no signing configuration fails closed", async () => {
  const response = await call(signedRequest(), {});
  assert.equal(response.status, 503);
});

test("POST without signature is rejected with 401", async () => {
  const response = await call(new Request("http://localhost/test", { method: "POST", body: fixture }));
  assert.equal(response.status, 401);
});

test("POST with invalid signature is rejected with 401", async () => {
  const response = await call(signedRequest({ signature: "sha256=not-valid" }));
  assert.equal(response.status, 401);
});

test("POST with signed invalid JSON is rejected with 400", async () => {
  const response = await call(signedRequest({ body: "{not-json}" }));
  assert.equal(response.status, 400);
});

test("valid signed POST cannot forward when launch switch is off", async () => {
  let forwarded = false;
  const response = await call(signedRequest(), sampleEnv, async () => { forwarded = true; return new Response(null, { status: 200 }); });
  assert.equal(response.status, 503);
  assert.equal(forwarded, false);
});

test("valid signed payload for wrong site is skipped", async () => {
  const updated = fixture.replace('"siteId":12345', '"siteId":99999');
  const response = await call(signedRequest({ body: updated }));
  assert.equal(response.status, 204);
});

test("valid signed event of different type is skipped", async () => {
  const updated = fixture.replace('"client.created"', '"client.updated"');
  const response = await call(signedRequest({ body: updated }));
  assert.equal(response.status, 204);
});

test("signed client.created with no email/phone is skipped", async () => {
  const data = JSON.parse(fixture);
  data.eventData.email = null;
  data.eventData.mobilePhone = null;
  const response = await call(signedRequest({ body: JSON.stringify(data) }));
  assert.equal(response.status, 204);
});

test("valid signed client.created forwards minimal fields and returns 204", async () => {
  let outbound;
  const env = { ...sampleEnv, FORWARD_TO_ZAPIER: "true" };
  const response = await call(signedRequest(), env, async (url, options) => {
    outbound = { url, options, body: JSON.parse(options.body) };
    return new Response("OK", { status: 200 });
  });
  assert.equal(response.status, 204);
  assert.equal(outbound.url, env.ZAPIER_CATCH_HOOK_URL);
  assert.equal(outbound.body.eventData.clientId, "TEST001");
  assert.equal(outbound.body.eventData.firstName, "Test");
  assert.equal(outbound.body.eventData.email, "test-client@example.com");
  assert.equal(outbound.body.source, "Mindbody");
  assert.equal(outbound.body.eventData.birthDateTime, undefined);
});

test("Zapier non-2xx causes retryable 502", async () => {
  const env = { ...sampleEnv, FORWARD_TO_ZAPIER: "true" };
  const response = await call(signedRequest(), env, async () => new Response("Bad gateway", { status: 500 }));
  assert.equal(response.status, 502);
});

test("Zapier network failure causes retryable 502", async () => {
  const env = { ...sampleEnv, FORWARD_TO_ZAPIER: "true" };
  const response = await call(signedRequest(), env, async () => { throw new Error("offline"); });
  assert.equal(response.status, 502);
});

test("Zapier URL must be trusted HTTPS catch endpoint", async () => {
  const env = { ...sampleEnv, FORWARD_TO_ZAPIER: "true", ZAPIER_CATCH_HOOK_URL: "http://example.com/" };
  const response = await call(signedRequest(), env);
  assert.equal(response.status, 503);
});
