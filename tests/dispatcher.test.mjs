import test, { before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { dispatch } from "../src/dispatcher.mjs";
import { handleMindbodyWebhook } from "../src/relay.mjs";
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
globalThis.fetch = async () => {
  throw new Error("External HTTP disabled in tests");
};
const queue = (event = fixture) =>
  handleMindbodyWebhook(signedRequest(event), { env, getOutbox: () => store, logger });
const run = (fetchImpl, options = {}) =>
  dispatch({ env, getOutbox: () => store, logger, fetchImpl, ...options });
const row = async () => (await db.query("SELECT * FROM relay_events")).rows[0];

test("disabled worker never opens storage or makes a network request", async () => {
  assert.deepEqual(
    await dispatch({
      env: {},
      getOutbox: () => {
        throw new Error();
      }
    }),
    { enabled: false }
  );
});
test("worker rejects missing site and unsafe destination before storage", async () => {
  for (const config of [
    { ...env, MINDBODY_SITE_ID: undefined },
    { ...env, ZAPIER_CATCH_HOOK_URL: "https://example.com" }
  ]) {
    await assert.rejects(() => run(undefined, { env: config }), /not configured/);
  }
});
test("successful delivery preserves mappings, disables redirects and clears PII", async () => {
  await queue();
  let sent;
  const result = await run(async (url, options) => {
    sent = { url, ...options };
    return new Response(null, { status: 200 });
  });
  assert.equal(result.delivered, 1);
  assert.equal(sent.url, env.ZAPIER_CATCH_HOOK_URL);
  assert.equal(sent.redirect, "manual");
  assert.equal(sent.signal.aborted, false);
  assert.match(sent.headers["Idempotency-Key"], /^[a-f0-9]{64}$/);
  assert.equal(JSON.parse(sent.body).eventData.clientId, "TEST001");
  assert.equal((await row()).status, "delivered");
  assert.equal((await row()).payload, null);
});
test("delivered events are never re-sent, including after receipt of duplicates", async () => {
  await queue();
  let sends = 0;
  const transport = async () => {
    sends++;
    return new Response(null, { status: 204 });
  };
  await run(transport);
  await queue();
  await run(transport);
  assert.equal(sends, 1);
});
test("multiple workers claiming the same event produce only one delivery", async () => {
  await queue();
  let sends = 0;
  const transport = async () => {
    sends++;
    return new Response(null, { status: 200 });
  };
  await Promise.all([run(transport), run(transport), run(transport)]);
  assert.equal(sends, 1);
});
test("explicit rejection schedules backoff and later retries successfully", async () => {
  await queue();
  await run(async () => new Response("untrusted downstream body", { status: 500 }));
  assert.equal((await row()).status, "pending");
  assert.equal((await row()).attempts, 1);
  assert((await row()).next_attempt_at > new Date());
  let sends = 0;
  await run(async () => {
    sends++;
    return new Response(null, { status: 200 });
  });
  assert.equal(sends, 0);
  await db.exec(
    "UPDATE relay_events SET next_attempt_at = now() - interval '1 second'"
  );
  await run(async () => new Response(null, { status: 200 }));
  assert.equal((await row()).status, "delivered");
  assert.equal((await row()).attempts, 2);
});
test("429 and redirects are treated as rejections and never followed", async () => {
  for (const status of [429, 302]) {
    await db.exec("TRUNCATE relay_events");
    await queue();
    await run(
      async () =>
        new Response(null, { status, headers: { Location: "http://127.0.0.1/" } })
    );
    assert.equal((await row()).status, "pending");
  }
});
test("retries are capped at eight attempts", async () => {
  await queue();
  let sends = 0;
  for (let i = 0; i < 10; i++) {
    await db.exec(
      "UPDATE relay_events SET next_attempt_at = now() - interval '1 second'"
    );
    await run(async () => {
      sends++;
      return new Response(null, { status: 503 });
    });
  }
  assert.equal(sends, 8);
  assert.equal((await row()).status, "needs_review");
});
test("timeouts and network failures are held for review without blind retries", async () => {
  for (const name of ["TimeoutError", "TypeError"]) {
    await db.exec("TRUNCATE relay_events");
    await queue();
    let sends = 0;
    await run(async () => {
      sends++;
      throw Object.assign(new Error("private response data"), { name });
    });
    assert.equal((await row()).status, "needs_review");
    await run(async () => {
      sends++;
      return new Response(null, { status: 200 });
    });
    assert.equal(sends, 1);
  }
});
test("crash after claim is held for review rather than automatically replayed", async () => {
  await queue();
  await store.claim(12345);
  await db.exec("UPDATE relay_events SET updated_at = now() - interval '3 minutes'");
  await run(async () => {
    assert.fail("must not send an uncertain event");
  });
  assert.equal((await row()).status, "needs_review");
});
test("persistence failure after successful delivery never causes an automatic resend", async () => {
  await queue();
  let sends = 0;
  await assert.rejects(
    () =>
      run(
        async () => {
          sends++;
          return new Response(null, { status: 200 });
        },
        {
          getOutbox: () => ({
            ...store,
            delivered: async () => {
              throw new Error("private driver error");
            }
          })
        }
      ),
    /storage unavailable/
  );
  assert.equal((await row()).status, "sending");
  await run(async () => {
    sends++;
    return new Response(null, { status: 200 });
  });
  assert.equal(sends, 1);
});
test("expired contact payload is purged while deduplication survives", async () => {
  await queue();
  await db.exec("UPDATE relay_events SET created_at = now() - interval '8 days'");
  await run(async () => {
    assert.fail("expired payload must not be sent");
  });
  assert.equal((await row()).status, "expired");
  assert.equal((await row()).payload, null);
  await queue();
  assert.equal((await row()).status, "expired");
});
test("worker processes only configured site, at most three events per run", async () => {
  for (let i = 0; i < 5; i++) await queue({ ...fixture, messageId: `synthetic-${i}` });
  let sends = 0;
  assert.equal(
    (
      await run(
        async () => {
          sends++;
          return new Response(null, { status: 200 });
        },
        { env: { ...env, MINDBODY_SITE_ID: "99999" } }
      )
    ).delivered,
    0
  );
  await run(async () => {
    sends++;
    return new Response(null, { status: 200 });
  });
  assert.equal(sends, 3);
});
test("worker honors execution budget before claiming another event", async () => {
  await queue();
  let ticks = 0;
  await run(async () => assert.fail("budget exhausted"), {
    now: () => (ticks++ === 0 ? 0 : 21_000)
  });
  assert.equal((await row()).status, "pending");
});
test("SQL parameterization handles untrusted IDs and contact names as data", async () => {
  await queue({
    ...fixture,
    messageId: "synthetic'; DROP TABLE relay_events; --",
    eventData: { ...fixture.eventData, firstName: "O'Brien" }
  });
  assert.equal((await row()).payload.eventData.firstName, "O'Brien");
});
