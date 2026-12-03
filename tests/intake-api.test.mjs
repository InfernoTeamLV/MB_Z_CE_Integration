import test from "node:test";
import assert from "node:assert/strict";
import {
  intakeFixture,
  intakeEnv,
  createSyntheticMindbody,
  jsonResponse
} from "./intake-helpers.mjs";
import { createMindbodyApi, MindbodyError } from "../src/intake/mindbody.mjs";

globalThis.fetch = async () => {
  throw new Error("External HTTP disabled in tests");
};
const apiFor = (vendor, options = {}) =>
  createMindbodyApi(intakeEnv, {
    fetchImpl: vendor.fetch,
    authCache: {},
    ...options
  });

test("Mindbody test-mode validation uses approved fields, staff auth and no login/waiver flags", async () => {
  const vendor = createSyntheticMindbody();
  const api = apiFor(vendor);
  assert.equal((await api.findExisting(intakeFixture)).kind, "none");
  assert.ok((await api.requiredFields()).includes("HomePhone"));
  assert.deepEqual(await api.create(intakeFixture, { test: true }), {
    validated: true
  });
  assert.equal(vendor.state.creations, 0);
  const auth = vendor.state.calls.filter((call) => call.path.endsWith("/issue"));
  assert.equal(auth.length, 1);
  assert.equal(auth[0].body.Username, intakeEnv.MINDBODY_STAFF_USERNAME);
  const search = vendor.state.calls.find((call) => call.path.endsWith("/clients"));
  assert.equal(search.query.get("request.searchText"), intakeFixture.contact.email);
  assert.equal(search.query.get("request.includeInactive"), "true");
  assert.equal(search.options.headers.Authorization, "Bearer synthetic-staff-token");
  const create = vendor.state.calls.find((call) => call.path.endsWith("/addclient"));
  assert.equal(create.body.Test, true);
  assert.equal(create.body.HomePhone, create.body.MobilePhone);
  assert.equal(Object.hasOwn(create.body, "Password"), false);
  assert.equal(Object.hasOwn(create.body, "Username"), false);
  assert.equal(Object.hasOwn(create.body, "LiabilityRelease"), false);
  for (const name of [
    "SendAccountEmails",
    "SendScheduleEmails",
    "SendPromotionalEmails",
    "SendAccountTexts",
    "SendScheduleTexts",
    "SendPromotionalTexts"
  ])
    assert.equal(create.body[name], false);
  for (const call of vendor.state.calls) {
    assert.equal(call.options.redirect, "manual");
    assert.equal(call.options.headers["API-Key"], intakeEnv.MINDBODY_API_KEY);
    assert.equal(call.options.headers.siteId, "12345");
    assert.equal(call.options.signal instanceof AbortSignal, true);
  }
});

test("staff tokens are refreshed before expiry and isolated when credentials change", async () => {
  let clock = Date.parse("2026-12-02T12:00:00Z");
  const vendor = createSyntheticMindbody({
    intercept: (url) =>
      url.pathname.endsWith("/issue")
        ? jsonResponse({
            TokenType: "Bearer",
            AccessToken: "synthetic-staff-token",
            Expires: new Date(clock + 120_000).toISOString()
          })
        : null
  });
  const cache = {};
  const api = apiFor(vendor, { now: () => clock, authCache: cache });
  await api.requiredFields();
  await api.requiredFields();
  assert.equal(
    vendor.state.calls.filter((call) => call.path.endsWith("/issue")).length,
    1
  );
  clock += 70_000;
  await api.requiredFields();
  assert.equal(
    vendor.state.calls.filter((call) => call.path.endsWith("/issue")).length,
    2
  );
  const other = createMindbodyApi(
    {
      ...intakeEnv,
      MINDBODY_STAFF_PASSWORD: "different-synthetic-password"
    },
    { fetchImpl: vendor.fetch, now: () => clock, authCache: cache }
  );
  await other.requiredFields();
  assert.equal(
    vendor.state.calls.filter((call) => call.path.endsWith("/issue")).length,
    3
  );
});

test("client matching searches every returned page before deciding to create", async () => {
  const vendor = createSyntheticMindbody({
    intercept: (url) => {
      if (!url.pathname.endsWith("/clients")) return null;
      const offset = Number(url.searchParams.get("request.offset"));
      return jsonResponse({
        PaginationResponse: { TotalResults: 101 },
        Clients:
          offset === 0
            ? Array.from({ length: 100 }, (_, index) => ({
                Id: "OTHER-" + index,
                UniqueId: index + 1,
                Email: "unrelated-" + index + "@example.com"
              }))
            : [
                {
                  Id: "FOUND",
                  UniqueId: 500,
                  FirstName: "Test",
                  LastName: "Client",
                  Email: intakeFixture.contact.email,
                  Active: true
                }
              ]
      });
    }
  });
  const result = await apiFor(vendor).findExisting(intakeFixture);
  assert.equal(result.kind, "match");
  assert.equal(result.client.id, "FOUND");
  assert.deepEqual(
    vendor.state.calls
      .filter((call) => call.path.endsWith("/clients"))
      .map((call) => call.query.get("request.offset")),
    ["0", "100"]
  );
});

test("excessive or inconsistent search results fail closed", async () => {
  for (const response of [
    { Clients: [] },
    { Clients: [], PaginationResponse: { TotalResults: 1 } }
  ]) {
    const vendor = createSyntheticMindbody({
      intercept: (url) =>
        url.pathname.endsWith("/clients") ? jsonResponse(response) : null
    });
    await assert.rejects(
      apiFor(vendor).findExisting(intakeFixture),
      (error) =>
        error instanceof MindbodyError && error.reason === "invalid_search_response"
    );
  }
  const vendor = createSyntheticMindbody({
    intercept: (url) =>
      url.pathname.endsWith("/clients")
        ? jsonResponse({
            PaginationResponse: { TotalResults: 301 },
            Clients: Array.from({ length: 100 }, () => ({
              Email: "unrelated@example.com"
            }))
          })
        : null
  });
  assert.deepEqual(await apiFor(vendor).findExisting(intakeFixture), {
    kind: "review",
    reason: "search_limit_reached"
  });
});

test("redirects are never followed and raw provider error text is discarded", async () => {
  const vendor = createSyntheticMindbody({
    intercept: () =>
      new Response(null, {
        status: 302,
        headers: { Location: "https://example.org/credential-trap" }
      })
  });
  await assert.rejects(apiFor(vendor).requiredFields(), MindbodyError);
  assert.equal(vendor.state.calls.length, 1);
  assert.equal(vendor.state.calls[0].options.redirect, "manual");
  const denied = createSyntheticMindbody({
    intercept: () =>
      jsonResponse(
        {
          Error: { Code: "Denied", Message: "PRIVATE-PASSWORD test-client@example.com" }
        },
        403
      )
  });
  await assert.rejects(apiFor(denied).requiredFields(), (error) => {
    assert.doesNotMatch(String(error) + JSON.stringify(error), /PRIVATE|example\.com/);
    assert.equal(error.retryable, false);
    return true;
  });
});

test("empty-body 429 responses are retryable reads and response size is bounded", async () => {
  const throttled = createSyntheticMindbody({
    intercept: () => new Response(null, { status: 429 })
  });
  await assert.rejects(
    apiFor(throttled).requiredFields(),
    (error) => error instanceof MindbodyError && error.retryable === true
  );
  const oversized = createSyntheticMindbody({
    intercept: (url) =>
      url.pathname.endsWith("/clients")
        ? new Response("x".repeat(1024 * 1024 + 1))
        : null
  });
  await assert.rejects(
    apiFor(oversized).findExisting(intakeFixture),
    (error) => error instanceof MindbodyError && error.reason === "invalid_api_response"
  );
});

test("malformed auth and creation responses cannot become valid client mappings", async () => {
  const invalidAuth = createSyntheticMindbody({
    intercept: () => jsonResponse({ TokenType: 42, AccessToken: "fake" })
  });
  await assert.rejects(
    apiFor(invalidAuth).requiredFields(),
    (error) =>
      error instanceof MindbodyError && error.reason === "invalid_staff_auth_response"
  );
  const invalidCreate = createSyntheticMindbody({
    intercept: (url) =>
      url.pathname.endsWith("/addclient")
        ? jsonResponse({ Client: { Id: "bad", UniqueId: 0 } })
        : null
  });
  await assert.rejects(
    apiFor(invalidCreate).create(intakeFixture),
    (error) =>
      error instanceof MindbodyError && error.reason === "invalid_client_reference"
  );
});
