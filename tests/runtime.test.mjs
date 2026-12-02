import test from "node:test";
import assert from "node:assert/strict";
import { environment } from "../src/runtime.mjs";
import handler from "../netlify/functions/mindbody-webhook.mjs";
import dispatcher, { config } from "../netlify/functions/dispatch-mindbody.mjs";

test("Netlify environment reader disables forwarding outside production", async () => {
  const original = globalThis.Netlify;
  globalThis.Netlify = {
    env: {
      get: (name) =>
        ({
          MINDBODY_SITE_ID: "12345",
          MINDBODY_WEBHOOK_SIGNATURE_KEY: "synthetic",
          WEBHOOK_FORWARDING_ENABLED: "true"
        })[name]
    }
  };
  try {
    for (const context of [
      undefined,
      {},
      { deploy: { context: "deploy-preview" } },
      { deploy: { context: "dev" } },
      { deploy: { context: "branch-deploy" } }
    ])
      assert.equal(environment(context).WEBHOOK_FORWARDING_ENABLED, "false");
    assert.equal(
      environment({ deploy: { context: "production" } }).WEBHOOK_FORWARDING_ENABLED,
      "true"
    );
    for (const method of ["HEAD", "GET"]) {
      const health = await handler(
        new Request("http://localhost/test", { method }),
        {}
      );
      assert.equal(health.status, 200);
      assert.equal(await health.text(), "");
    }
    const response = await dispatcher(new Request("http://localhost/test"), {});
    assert.deepEqual(await response.json(), { enabled: false });
    assert.equal(config.schedule, "* * * * *");
  } finally {
    globalThis.Netlify = original;
  }
});
