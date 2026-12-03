import test, { before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import {
  intakeDatabase,
  intakeFixture,
  intakeEnv,
  quietIntakeLogger,
  createSyntheticMindbody,
  jsonResponse
} from "./intake-helpers.mjs";
import { handleCoachEngineIntake } from "../src/intake/receiver.mjs";
import { createIntakeOutbox } from "../src/intake/outbox.mjs";
import { dispatchIntake } from "../src/intake/dispatcher.mjs";
import { createMindbodyApi, MindbodyError } from "../src/intake/mindbody.mjs";
import {
  MAX_INTAKE_BYTES,
  birthDate,
  clientBody,
  supportedRequirements
} from "../src/intake/policy.mjs";
import { intakeEnvironment } from "../src/intake/runtime.mjs";

globalThis.fetch = async () => {
  throw new Error("External HTTP disabled in tests");
};
let db, store;
before(async () => {
  ({ db, store } = await intakeDatabase());
});
beforeEach(async () => {
  await db.exec("TRUNCATE intake_jobs, relay_events");
});
after(async () => {
  await db.close();
});

const clone = () => structuredClone(intakeFixture);
const request = (payload = intakeFixture, headers = {}) =>
  new Request("http://localhost/.netlify/functions/coachengine-intake", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + intakeEnv.COACHENGINE_INTAKE_SECRET,
      ...headers
    },
    body:
      typeof payload === "string" || payload instanceof Uint8Array
        ? payload
        : JSON.stringify(payload)
  });
const call = (req = request(), options = {}) =>
  handleCoachEngineIntake(req, {
    env: intakeEnv,
    getOutbox: () => store,
    logger: quietIntakeLogger,
    ...options
  });
const row = async () => (await db.query("SELECT * FROM intake_jobs")).rows[0];
async function enqueue() {
  assert.equal((await call()).status, 202);
}
function worker(vendor, options = {}) {
  return dispatchIntake({
    env: intakeEnv,
    getOutbox: () => store,
    logger: quietIntakeLogger,
    getApi: () =>
      createMindbodyApi(intakeEnv, {
        fetchImpl: vendor.fetch,
        authCache: {}
      }),
    ...options
  });
}
const matchingClient = {
  Id: "EXISTING-1",
  UniqueId: 901,
  FirstName: "Test",
  LastName: "Client",
  Email: "test-client@example.com",
  BirthDate: "1990-01-01T00:00:00",
  Active: true
};

test("intake health checks bypass configuration and storage; methods are restricted", async () => {
  for (const method of ["GET", "HEAD"]) {
    const response = await call(new Request("http://localhost/test", { method }), {
      env: {},
      getOutbox() {
        throw new Error("Must not open storage");
      }
    });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "");
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  const response = await call(new Request("http://localhost/test", { method: "PUT" }));
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET, HEAD, POST");
});

test("intake configuration diagnostics name invalid settings without exposing their values", async () => {
  const cases = [
    { key: "MINDBODY_SITE_ID", value: "12345\n" },
    { key: "COACHENGINE_LOCATION_ID", value: "synthetic location" },
    { key: "COACHENGINE_INTAKE_FORM_ID", value: "" },
    { key: "COACHENGINE_INTAKE_SECRET", value: "private-invalid-secret\n" }
  ];
  for (const { key, value } of cases) {
    const errors = [];
    const response = await call(request(), {
      env: { ...intakeEnv, [key]: value },
      logger: { ...quietIntakeLogger, error: (...args) => errors.push(args) },
      getOutbox() {
        throw new Error("Must not open storage");
      }
    });
    assert.equal(response.status, 503);
    assert.equal(await response.text(), "Intake receiver not configured");
    assert.deepEqual(errors, [
      ["intake_receiver_not_configured", { invalidFields: [key] }]
    ]);
  }
  const errors = [];
  assert.equal(
    (
      await call(request(), {
        env: {},
        logger: { ...quietIntakeLogger, error: (...args) => errors.push(args) }
      })
    ).status,
    503
  );
  assert.deepEqual(errors, [
    [
      "intake_receiver_not_configured",
      {
        invalidFields: [
          "MINDBODY_SITE_ID",
          "COACHENGINE_LOCATION_ID",
          "COACHENGINE_INTAKE_FORM_ID",
          "COACHENGINE_INTAKE_SECRET"
        ]
      }
    ]
  ]);
});

test("intake requires an independent bearer secret, including while creation is off", async () => {
  for (const value of ["", "Bearer wrong", "Bearer " + "x".repeat(40), "sha256=fake"]) {
    assert.equal(
      (await call(request(intakeFixture, { Authorization: value }))).status,
      401
    );
  }
  assert.equal((await call(request(), { env: {} })).status, 503);
  const response = await call(request(), {
    env: { ...intakeEnv, MINDBODY_CLIENT_CREATION_ENABLED: "false" },
    getOutbox() {
      throw new Error("Must not store disabled requests");
    }
  });
  assert.equal(response.status, 503);
  assert.equal(await response.text(), "Mindbody client creation disabled");
});

test("intake checks media type, JSON, UTF-8 and body limits", async () => {
  assert.equal(
    (await call(request(intakeFixture, { "Content-Type": "text/plain" }))).status,
    415
  );
  assert.equal((await call(request("{broken"))).status, 400);
  assert.equal((await call(request(new Uint8Array([255])))).status, 400);
  assert.equal((await call(request(" ".repeat(MAX_INTAKE_BYTES + 1)))).status, 413);
  assert.equal(
    (await call(request("{}", { "Content-Length": String(MAX_INTAKE_BYTES + 1) })))
      .status,
    413
  );
});

test("intake rejects wrong form/location, caller-selected site and unapproved waiver data", async () => {
  const cases = [
    { ...clone(), locationId: "another-location" },
    { ...clone(), formId: "another-form" },
    { ...clone(), schemaVersion: 2 },
    { ...clone(), siteId: 99999 },
    { ...clone(), signature: "signature-image" }
  ];
  const health = clone();
  health.contact.healthLimitations = "must not be stored";
  cases.push(health, null, [], {});
  for (const payload of cases) assert.equal((await call(request(payload))).status, 422);
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM intake_jobs")).rows[0].n,
    0
  );
});

test("intake enforces required names, email, address, date and an international phone", async () => {
  for (const field of [
    "firstName",
    "lastName",
    "email",
    "phone",
    "birthDate",
    "addressLine1",
    "city",
    "state",
    "postalCode"
  ]) {
    const payload = clone();
    delete payload.contact[field];
    assert.equal((await call(request(payload))).status, 422, field);
  }
  for (const changes of [
    { email: "invalid" },
    { phone: "7025550123" },
    { birthDate: "02/30/2000" },
    { birthDate: "2999-01-01" },
    { firstName: "Test\nClient" },
    { country: "USA" }
  ]) {
    const payload = clone();
    Object.assign(payload.contact, changes);
    assert.equal((await call(request(payload))).status, 422);
  }
});

test("intake preserves calendar dates and uses the agreed phone in both API fields", () => {
  assert.equal(birthDate("02/29/2000"), "2000-02-29");
  assert.equal(birthDate("02/29/1900"), null);
  assert.equal(birthDate("1990-01-01T08:00:00Z"), null);
  const body = clientBody(intakeFixture);
  assert.equal(body.HomePhone, intakeFixture.contact.phone);
  assert.equal(body.MobilePhone, intakeFixture.contact.phone);
  assert.equal(body.BirthDate, "1990-01-01T00:00:00Z");
  assert.equal(body.SendPromotionalEmails, false);
  assert.equal(body.SendPromotionalTexts, false);
  assert.equal(Object.hasOwn(body, "Password"), false);
  assert.equal(Object.hasOwn(body, "LiabilityRelease"), false);
  assert.equal(
    supportedRequirements(["AddressLine1", "HomePhone", "BirthDate"], intakeFixture),
    true
  );
  assert.equal(supportedRequirements(["EmergContact"], intakeFixture), false);
});

test("intake cannot acknowledge a job with missing staff/API configuration", async () => {
  for (const key of [
    "MINDBODY_API_KEY",
    "MINDBODY_STAFF_USERNAME",
    "MINDBODY_STAFF_PASSWORD"
  ]) {
    assert.equal(
      (await call(request(), { env: { ...intakeEnv, [key]: "" } })).status,
      503
    );
  }
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM intake_jobs")).rows[0].n,
    0
  );
});

test("intake duplicates persist across outbox instances and concurrent requests", async () => {
  const responses = await Promise.all(Array.from({ length: 8 }, () => call()));
  assert.ok(responses.every((response) => response.status === 202));
  const restarted = createIntakeOutbox(db);
  assert.equal((await call(request(), { getOutbox: () => restarted })).status, 202);
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM intake_jobs")).rows[0].n,
    1
  );
});

test("changed contact data or a second contact using the same email needs review", async () => {
  await enqueue();
  for (const changes of [
    { addressLine1: "A different synthetic address" },
    { id: "synthetic-other-contact" },
    { email: "another-test@example.com" }
  ]) {
    const payload = clone();
    Object.assign(payload.contact, changes);
    assert.equal((await call(request(payload))).status, 409);
  }
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM intake_jobs")).rows[0].n,
    1
  );
});

test("a lost queue acknowledgement is safe to repeat and errors do not expose data", async () => {
  const logs = [];
  const logger = {
    info(...v) {
      logs.push(v);
    },
    warn(...v) {
      logs.push(v);
    },
    error(...v) {
      logs.push(v);
    }
  };
  const response = await call(request(), {
    logger,
    getOutbox: () => ({
      async enqueue(data) {
        await store.enqueue(data);
        throw new Error("SECRET test-client@example.com synthetic-password");
      }
    })
  });
  assert.equal(response.status, 503);
  assert.equal((await call()).status, 202);
  assert.doesNotMatch(JSON.stringify(logs), /SECRET|example\.com|synthetic-password/);
});

test("intake and the reverse relay use isolated database tables", async () => {
  await db.query(
    "INSERT INTO relay_events (event_key, payload_hash, site_id, payload) VALUES ($1,$2,$3,$4)",
    ["a".repeat(64), "b".repeat(64), 12345, JSON.stringify({ synthetic: true })]
  );
  await enqueue();
  const vendor = createSyntheticMindbody();
  assert.equal((await worker(vendor)).outcome, "created");
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM relay_events")).rows[0].n,
    1
  );
});

test("new intake creates one real-shaped profile request and clears its contact payload", async () => {
  await enqueue();
  const vendor = createSyntheticMindbody();
  assert.equal((await worker(vendor)).outcome, "created");
  const saved = await row();
  assert.equal(saved.status, "created");
  assert.equal(saved.attempts, 1);
  assert.equal(saved.payload, null);
  assert.equal(saved.mindbody_client_id, "SYNTHETIC-1");
  assert.equal(vendor.state.creations, 1);
  const posted = vendor.state.calls.find((call) => call.path.endsWith("/addclient"));
  assert.equal(posted.body.Test, false);
  assert.equal(posted.body.HomePhone, posted.body.MobilePhone);
  assert.equal(posted.options.redirect, "manual");
  assert.equal(posted.options.headers.siteId, "12345");
  assert.equal((await call()).status, 202);
  assert.equal((await worker(vendor)).outcome, "idle");
  assert.equal(vendor.state.creations, 1);
});

test("concurrent intake workers cannot send two creation requests for one job", async () => {
  await enqueue();
  const vendor = createSyntheticMindbody();
  await Promise.all([worker(vendor), worker(vendor)]);
  assert.equal(vendor.state.creations, 1);
  assert.equal((await row()).status, "created");
});

test("an exact existing profile is linked without updating it or creating another", async () => {
  await enqueue();
  const vendor = createSyntheticMindbody({ clients: [matchingClient] });
  assert.equal((await worker(vendor)).outcome, "matched");
  assert.equal((await row()).mindbody_client_id, "EXISTING-1");
  assert.equal((await row()).payload, null);
  assert.equal(vendor.state.creations, 0);
  assert.equal(
    vendor.state.calls.some((call) => call.path.endsWith("/addclient")),
    false
  );
});

test("shared email, conflicting birthday, masked identity and inactive profiles are held", async () => {
  for (const clients of [
    [matchingClient, { ...matchingClient, Id: "EXISTING-2", UniqueId: 902 }],
    [{ ...matchingClient, FirstName: "Another" }],
    [{ ...matchingClient, BirthDate: "1991-01-01T00:00:00" }],
    [{ ...matchingClient, Email: undefined }],
    [{ ...matchingClient, Active: false }]
  ]) {
    await db.exec("TRUNCATE intake_jobs");
    await enqueue();
    const vendor = createSyntheticMindbody({ clients });
    assert.equal((await worker(vendor)).outcome, "needs_review");
    assert.equal((await row()).status, "needs_review");
    assert.equal(vendor.state.creations, 0);
  }
});

test("new business-required fields block creation rather than fabricating values", async () => {
  await enqueue();
  const vendor = createSyntheticMindbody({
    intercept: (url) =>
      url.pathname.endsWith("/requiredclientfields")
        ? jsonResponse({ RequiredClientFields: ["Gender"] })
        : null
  });
  assert.equal((await worker(vendor)).outcome, "needs_review");
  assert.equal((await row()).reason_code, "required_fields_not_supported");
  assert.equal(vendor.state.creations, 0);
});

test("safe reads retry with backoff and stop after eight attempts", async () => {
  await enqueue();
  const api = {
    async findExisting() {
      throw new MindbodyError("api_rejected", { status: 429, retryable: true });
    }
  };
  assert.equal((await worker(null, { getApi: () => api })).outcome, "retry");
  assert.equal((await row()).status, "pending");
  assert.ok(new Date((await row()).next_attempt_at).getTime() > Date.now());
  await db.exec("UPDATE intake_jobs SET attempts = 7, next_attempt_at = now()");
  assert.equal((await worker(null, { getApi: () => api })).outcome, "needs_review");
  assert.equal((await row()).status, "needs_review");
  assert.equal((await row()).attempts, 8);
});

test("authentication failures are held without repeatedly attempting staff login", async () => {
  await enqueue();
  const vendor = createSyntheticMindbody({
    intercept: () =>
      jsonResponse({ Error: { Code: "Denied", Message: "PRIVATE" } }, 403)
  });
  assert.equal((await worker(vendor)).outcome, "needs_review");
  assert.equal(vendor.state.calls.length, 1);
  assert.equal(vendor.state.creations, 0);
});

test("an ambiguous creation response is never automatically retried", async () => {
  await enqueue();
  const vendor = createSyntheticMindbody({
    intercept: (url, _options, _body, state) => {
      if (url.pathname.endsWith("/addclient")) {
        state.creations++;
        throw new Error("Transport lost after an external side effect");
      }
    }
  });
  assert.equal((await worker(vendor)).outcome, "needs_review");
  assert.equal((await row()).reason_code, "create_result_uncertain");
  assert.equal((await call()).status, 202);
  assert.equal((await worker(vendor)).outcome, "idle");
  assert.equal(vendor.state.creations, 1);
});

test("explicit creation rejections also require review instead of another POST", async () => {
  for (const status of [400, 429, 500]) {
    await db.exec("TRUNCATE intake_jobs");
    await enqueue();
    const vendor = createSyntheticMindbody({
      intercept: (url) =>
        url.pathname.endsWith("/addclient")
          ? jsonResponse({ Error: { Code: "Rejected" } }, status)
          : null
    });
    assert.equal((await worker(vendor)).outcome, "needs_review");
    assert.equal(
      vendor.state.calls.filter((call) => call.path.endsWith("/addclient")).length,
      1
    );
  }
});

test("a concurrent external duplicate is reconciled by read, with no second creation POST", async () => {
  await enqueue();
  const vendor = createSyntheticMindbody({
    intercept: (url, _options, _body, state) => {
      if (url.pathname.endsWith("/addclient")) {
        state.clients.push(matchingClient);
        return jsonResponse({ Error: { Code: "InvalidClientCreation" } }, 400);
      }
    }
  });
  assert.equal((await worker(vendor)).outcome, "matched");
  assert.equal((await row()).mindbody_client_id, "EXISTING-1");
  assert.equal(
    vendor.state.calls.filter((call) => call.path.endsWith("/addclient")).length,
    1
  );
});

test("lost completion acknowledgements cannot cause a second profile creation", async () => {
  await enqueue();
  const vendor = createSyntheticMindbody();
  const broken = {
    ...store,
    async complete(...args) {
      await store.complete(...args);
      throw new Error("Lost database acknowledgement");
    }
  };
  await assert.rejects(
    worker(vendor, { getOutbox: () => broken }),
    /storage unavailable/
  );
  assert.equal((await row()).status, "created");
  assert.equal((await worker(vendor)).outcome, "idle");
  assert.equal(vendor.state.creations, 1);
});

test("expired read leases can retry, but expired creation leases require review", async () => {
  await enqueue();
  const first = await store.claim(12345);
  await db.exec(
    "UPDATE intake_jobs SET lease_expires_at = now() - interval '1 second'"
  );
  await store.maintain();
  assert.equal((await row()).status, "pending");
  await db.exec("UPDATE intake_jobs SET next_attempt_at = now()");
  const second = await store.claim(12345);
  await assert.rejects(store.markCreating(first), /lease changed/);
  await store.markCreating(second);
  await db.exec(
    "UPDATE intake_jobs SET lease_expires_at = now() - interval '1 second'"
  );
  await store.maintain();
  assert.equal((await row()).status, "needs_review");
  assert.equal(await store.claim(12345), null);
});

test("retention clears review payloads without discarding duplicate protection", async () => {
  await enqueue();
  const item = await store.claim(12345);
  await store.review(item, "synthetic_review");
  await db.exec("UPDATE intake_jobs SET created_at = now() - interval '8 days'");
  await store.maintain();
  assert.equal((await row()).status, "expired");
  assert.equal((await row()).payload, null);
  assert.equal((await call()).status, 202);
  assert.equal(await store.claim(12345), null);
});

test("changed source configuration is held before accessing the Mindbody API", async () => {
  await enqueue();
  const result = await worker(null, {
    env: { ...intakeEnv, COACHENGINE_INTAKE_FORM_ID: "different-form" },
    getApi() {
      throw new Error("Must not access API");
    }
  });
  assert.equal(result.outcome, "needs_review");
  assert.equal((await row()).reason_code, "source_configuration_changed");
});

test("disabled workers and nonproduction runtime contexts fail closed", async () => {
  assert.deepEqual(
    await dispatchIntake({
      env: { ...intakeEnv, MINDBODY_CLIENT_CREATION_ENABLED: "false" },
      getOutbox() {
        throw new Error("Must not open storage");
      }
    }),
    { enabled: false }
  );
  const previous = globalThis.Netlify;
  globalThis.Netlify = { env: { get: (key) => intakeEnv[key] } };
  try {
    for (const name of [
      "deploy-preview",
      "branch-deploy",
      "dev",
      "dev-server",
      undefined
    ]) {
      assert.equal(
        intakeEnvironment({ deploy: { context: name } })
          .MINDBODY_CLIENT_CREATION_ENABLED,
        "false"
      );
    }
    assert.equal(
      intakeEnvironment({ deploy: { context: "production" } })
        .MINDBODY_CLIENT_CREATION_ENABLED,
      "true"
    );
  } finally {
    globalThis.Netlify = previous;
  }
});
