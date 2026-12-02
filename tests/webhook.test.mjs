import test, { before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import {
  handleMindbodyWebhook,
  MAX_BODY_BYTES,
  validZapierUrl
} from "../src/relay.mjs";
import { createOutbox } from "../src/outbox.mjs";
import { database, fixture, env, logger, signedRequest } from "./helpers.mjs";

let db, store;
before(async () => {
  ({ db, store } = await database());
});
beforeEach(async () => {
  await db.exec("TRUNCATE relay_events");
});
after(async () => {
  await db.close();
});
const call = (request = signedRequest(), options = {}) =>
  handleMindbodyWebhook(request, { env, getOutbox: () => store, logger, ...options });
const changed = (changes) => ({
  ...fixture,
  eventData: { ...fixture.eventData, ...changes }
});

// A test that accidentally tries to make an external request must fail.
globalThis.fetch = async () => {
  throw new Error("External HTTP disabled in tests");
};

test("HEAD and GET return empty health responses without configuration or storage", async () => {
  for (const method of ["HEAD", "GET"]) {
    const response = await call(new Request("http://localhost/test", { method }), {
      env: {},
      getOutbox: () => {
        throw new Error("Health checks must not access storage");
      }
    });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  }
});

test("unsupported methods return 405 and Allow", async () => {
  for (const method of ["PUT", "PATCH", "DELETE", "OPTIONS"]) {
    const response = await call(new Request("http://localhost/test", { method }));
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "GET, HEAD, POST");
  }
});
test("missing key, invalid site configuration and unset flag fail closed", async () => {
  for (const config of [
    {},
    { ...env, MINDBODY_WEBHOOK_SIGNATURE_KEY: "" },
    { ...env, MINDBODY_SITE_ID: "oops" },
    { ...env, MINDBODY_SITE_ID: "0" },
    { ...env, WEBHOOK_FORWARDING_ENABLED: undefined },
    { ...env, WEBHOOK_FORWARDING_ENABLED: "TRUE" }
  ]) {
    assert.equal((await call(signedRequest(), { env: config })).status, 503);
  }
});
test("legacy FORWARD_TO_ZAPIER cannot enable forwarding", async () => {
  assert.equal(
    (
      await call(signedRequest(), {
        env: {
          ...env,
          WEBHOOK_FORWARDING_ENABLED: undefined,
          FORWARD_TO_ZAPIER: "true"
        }
      })
    ).status,
    503
  );
});
test("missing, malformed, Unicode, hex and incorrect signatures return 401", async () => {
  const request = signedRequest();
  request.headers.delete("X-Mindbody-Signature");
  assert.equal((await call(request)).status, 401);
  for (const signature of [
    "sha256=not-valid",
    `sha256=${"a".repeat(64)}`,
    `sha256=${"é".repeat(43)}=`,
    `sha256=${"a".repeat(43)}=`,
    "SHA256=wrong"
  ]) {
    assert.equal((await call(signedRequest(fixture, { signature }))).status, 401);
  }
  assert.equal((await call(signedRequest(fixture, { key: "wrong-key" }))).status, 401);
});
test("signature covers exact raw bytes, including whitespace", async () => {
  const request = signedRequest(JSON.stringify(fixture));
  const altered = signedRequest(JSON.stringify(fixture) + "\n", {
    signature: request.headers.get("X-Mindbody-Signature")
  });
  assert.equal((await call(altered)).status, 401);
  assert.equal(
    (await call(signedRequest(JSON.stringify(fixture, null, 2)))).status,
    202
  );
});
test("signed malformed JSON or UTF8 is rejected", async () => {
  assert.equal((await call(signedRequest("{broken}"))).status, 400);
  assert.equal((await call(signedRequest(new Uint8Array([255, 255])))).status, 400);
});
test("unexpected envelope shapes and schema values return 422", async () => {
  for (const event of [
    null,
    [],
    {},
    { ...fixture, eventData: [] },
    { ...fixture, eventSchemaVersion: 2 },
    { ...fixture, messageId: "" },
    { ...fixture, messageId: {} }
  ]) {
    assert.equal((await call(signedRequest(JSON.stringify(event)))).status, 422);
  }
});
test("missing or malformed required contact fields are rejected", async () => {
  for (const data of [
    { clientId: "" },
    { clientId: {} },
    { siteId: "12345" },
    { firstName: {} },
    { email: "bad" },
    { email: "test\n@example.com" },
    { mobilePhone: "123" },
    { lastName: "x".repeat(201) }
  ]) {
    assert.equal((await call(signedRequest(changed(data)))).status, 422);
  }
});
test("wrong site, unrelated event and clients without contact channels are ignored", async () => {
  for (const event of [
    changed({ siteId: 99999 }),
    { ...fixture, eventId: "client.updated" },
    changed({ email: null, mobilePhone: null })
  ]) {
    assert.equal((await call(signedRequest(event))).status, 204);
  }
  assert.equal(
    (await db.query("SELECT count(*)::int AS count FROM relay_events")).rows[0].count,
    0
  );
});
test("negative sandbox site IDs are supported", async () => {
  assert.equal(
    (
      await call(signedRequest(changed({ siteId: -1517 })), {
        env: { ...env, MINDBODY_SITE_ID: "-1517" }
      })
    ).status,
    202
  );
});
test("disabled forwarding neither queues nor connects to storage", async () => {
  const response = await call(signedRequest(), {
    env: { ...env, WEBHOOK_FORWARDING_ENABLED: "false" },
    getOutbox: () => {
      throw new Error("must not connect");
    }
  });
  assert.equal(response.status, 503);
  assert.equal(await response.text(), "Forwarding disabled");
});
test("only approved fields are queued, maintaining existing Zap mappings", async () => {
  const event = changed({
    birthDateTime: "2000-01-01",
    addressLine1: "synthetic address",
    firstName: " Test ",
    email: " test-client@example.com ",
    mobilePhone: "+1 (702) 555-0100"
  });
  assert.equal((await call(signedRequest(event))).status, 202);
  const { payload } = (await db.query("SELECT payload FROM relay_events")).rows[0];
  assert.deepEqual(Object.keys(payload).sort(), [
    "eventData",
    "eventId",
    "eventSchemaVersion",
    "messageId",
    "source"
  ]);
  assert.deepEqual(Object.keys(payload.eventData).sort(), [
    "clientId",
    "email",
    "firstName",
    "lastName",
    "mobilePhone",
    "siteId"
  ]);
  assert.equal(payload.eventData.firstName, "Test");
  assert.equal(payload.eventData.email, "test-client@example.com");
});
test("duplicates remain deduplicated across distinct handler and storage instances", async () => {
  assert.equal((await call()).status, 202);
  const restarted = createOutbox(db);
  assert.equal(
    (await call(signedRequest(), { getOutbox: () => restarted })).status,
    202
  );
  assert.equal(
    (await db.query("SELECT count(*)::int AS count FROM relay_events")).rows[0].count,
    1
  );
});
test("concurrent duplicate arrivals create a single persistent row", async () => {
  const responses = await Promise.all(Array.from({ length: 20 }, () => call()));
  assert(responses.every((response) => response.status === 202));
  assert.equal(
    (await db.query("SELECT count(*)::int AS count FROM relay_events")).rows[0].count,
    1
  );
});
test("reused message ID with changed approved contact data is rejected", async () => {
  await call();
  assert.equal(
    (await call(signedRequest(changed({ firstName: "Different" })))).status,
    409
  );
});
test("store failures return retryable 503 and redact exception details", async () => {
  const logs = [];
  const response = await call(signedRequest(), {
    logger: { ...logger, error: (...args) => logs.push(args) },
    getOutbox: () => ({
      enqueue: async () => {
        throw new Error("test-client@example.com unit-test-secret");
      }
    })
  });
  assert.equal(response.status, 503);
  assert.deepEqual(logs, [["relay_queue_unavailable"]]);
  assert(!JSON.stringify(logs).includes("test-client"));
});
test("a lost database acknowledgement is safe to retry after persistence", async () => {
  const response = await call(signedRequest(), {
    getOutbox: () => ({
      enqueue: async (event) => {
        await store.enqueue(event);
        throw new Error("simulated lost commit acknowledgement");
      }
    })
  });
  assert.equal(response.status, 503);
  assert.equal((await call()).status, 202);
  assert.equal(
    (await db.query("SELECT count(*)::int AS count FROM relay_events")).rows[0].count,
    1
  );
});

test("oversized body is rejected even with no Content-Length", async () => {
  assert.equal((await call(signedRequest("x".repeat(MAX_BODY_BYTES + 1)))).status, 413);
  assert.equal(
    (
      await call(
        signedRequest(fixture, {
          headers: { "Content-Length": String(MAX_BODY_BYTES + 1) }
        })
      )
    ).status,
    413
  );
});
test("read failure is handled without logging raw errors", async () => {
  const request = new Request("http://localhost/test", {
    method: "POST",
    duplex: "half",
    body: new ReadableStream({
      start(controller) {
        controller.error(new Error("private data"));
      }
    })
  });
  assert.equal((await call(request)).status, 400);
});
test("destination validation rejects SSRF, redirects, queries, credentials and non-default ports", async () => {
  for (const url of [
    "http://hooks.zapier.com/hooks/catch/111/222/",
    "https://hooks.zapier.com.evil.test/hooks/catch/111/222/",
    "https://user:pass@hooks.zapier.com/hooks/catch/111/222/",
    "https://hooks.zapier.com:444/hooks/catch/111/222/",
    "https://hooks.zapier.com/hooks/catch/111/222/?url=bad",
    "https://hooks.zapier.com/hooks/catch/111/222/#bad",
    "https://127.0.0.1/hooks/catch/111/222/"
  ]) {
    assert.equal(validZapierUrl(url), false);
    assert.equal(
      (await call(signedRequest(), { env: { ...env, ZAPIER_CATCH_HOOK_URL: url } }))
        .status,
      503
    );
  }
  assert.equal(validZapierUrl(env.ZAPIER_CATCH_HOOK_URL), true);
});
