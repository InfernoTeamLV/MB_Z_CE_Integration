# Mindbody → Netlify → Zapier → Coach Engine

A ready-to-open VS Code project for the Inferno Hot Pilates `client.created` integration.

**Current state:** deployable, tested receiver. **Forwarding is OFF by default.** No credentials are included.

```text
Mindbody (client.created)
     |
     | POST + X-Mindbody-Signature
     v
Netlify Function
     | checks HMAC, event, site ID, launch switch
     v
Zapier Catch Hook
     v
LeadConnector — Add/Update Contact
     v
Coach Engine Contacts
```

## Quick start in VS Code (Windows PowerShell)

1. Unzip and open `mindbody-coachengine-relay` in VS Code.
2. Open Terminal → New Terminal.
3. Verify Node.js `22.13+`: `node --version`.
4. Run `npm install` (installs the Netlify CLI as a development dependency).
5. Run `Copy-Item .env.example .env` (for local-only testing).
6. Run `npm test` — all tests should pass without hitting Mindbody or Zapier.
7. Run `npm run dev` — if prompted, sign in and link/create the Netlify project.
8. Open Insomnia and test `http://localhost:8888/.netlify/functions/mindbody-webhook` with method `HEAD`. Expect `200`.

For exact Insomnia instructions, see [insomnia/TESTING.md](insomnia/TESTING.md).

## Deploy with GitHub + Netlify

1. Create a **private** GitHub repository, e.g. `mindbody-coachengine-relay`.
2. Commit the project files — **never commit `.env`**.
3. In the Netlify dashboard, choose **Add new project → Import existing project → GitHub** and select the repository.
4. Netlify reads `netlify.toml`. Publish directory: `public`; Functions: `netlify/functions`; build command not needed.
5. Deploy and inspect **Logs & Metrics → Functions** (menu wording may vary).
6. Test `HEAD https://YOUR-SITE.netlify.app/.netlify/functions/mindbody-webhook`. Expect `200`.

Netlify Functions use Node's Web `Request` and `Response`. The function is intentionally independent of your existing marketing website.

## Configure variables in Netlify

Project configuration → Environment variables. Add the following and make sure they're available to **Functions**.

| Name | Meaning | When to add |
| --- | --- | --- |
| `MINDBODY_SITE_ID` | Actual Inferno Mindbody Site ID | Before live testing |
| `MINDBODY_WEBHOOK_SIGNATURE_KEY` | The **messageSignatureKey** returned when creating the Mindbody subscription | After creating pending subscription |
| `ZAPIER_CATCH_HOOK_URL` | Existing Zapier Catch Hook URL | Before forwarding |
| `FORWARD_TO_ZAPIER` | `false` until ready; `true` enables forwarding | Keep `false` until signoff |

Never put secrets in your source code, GitHub, or a Zapier message. Redeploy Netlify after updating site environment variables.

The signing key is **NOT your Mindbody API key**. Mindbody generates it with the webhook subscription, and only the subscription creation response exposes the key.

## Mindbody subscription (Insomnia; after HEAD test)

**This part is NOT executed by this project automatically.**

**1. Create a pending subscription**

- Method: `POST`
- URL: `https://mb-api.mindbodyonline.com/push/api/v1/subscriptions`
- Headers: `API-Key: {{ api_key }}`, `Content-Type: application/json`, `User-Agent: CoachEngineIntegration/1.0`
- Body (JSON):

```json
{
  "eventIds": ["client.created"],
  "eventSchemaVersion": 1,
  "referenceId": "inferno-coachengine-client-sync",
  "webhookUrl": "https://YOUR-SITE.netlify.app/.netlify/functions/mindbody-webhook"
}
```

Mindbody validates your URL with `HEAD`; the result should be `PendingActivation` and include `subscriptionId` and `messageSignatureKey`.

**2. Save the secret immediately**

Save `messageSignatureKey` to Netlify's `MINDBODY_WEBHOOK_SIGNATURE_KEY` variable; store the subscription ID in your private operations notes (not in this repository). **It cannot be retrieved again through normal subscription read endpoints.** Redeploy.

**3. Complete safe tests**

- HEAD → `200`
- GET → `405`
- Unsigned POST → `401` (once secret & site ID are configured)
- Signed synthetic POST with forwarding disabled → `503` (intentional)
- Verify your Zapier test contact routing; turn off unwanted CRM notifications.
- Set `FORWARD_TO_ZAPIER=true`, redeploy, send one signed synthetic test event, verify it in Zapier & Coach Engine.

**4. Activate only when ready**

- Method: `PATCH`
- URL: `https://mb-api.mindbodyonline.com/push/api/v1/subscriptions/YOUR_SUBSCRIPTION_ID`
- Same Mindbody headers as above.
- JSON body:

```json
{
  "status": "Active"
}
```

- Confirm the response status is `Active`. Publish your Zap and ensure that all mappings use dynamic fields.

## What the function does

- `HEAD` returns `200` for Mindbody endpoint verification.
- Rejects unsupported methods and missing configuration.
- Verifies Mindbody's `X-Mindbody-Signature` with HMAC-SHA256 over the **raw body** using the **exact UTF-8 signing key string**.
- Filters for `client.created` on the configured site only.
- Forwards only `messageId`, `eventId`, `eventSchemaVersion`, `eventData.{siteId,clientId,firstName,lastName,email,mobilePhone}`, and `source`.
- Skips events with neither email nor mobile phone. Review this decision before launch if you need to synchronize every client.
- Never logs email, phone, full payload, webhook URL, or signing key.
- Returns `502` on Zapier delivery failure, allowing Mindbody to retry.

## Production-readiness / limitations

This is a **secure, deployable starter**, not a fully resilient event processing pipeline. Mindbody explicitly warns that webhooks can be duplicated or delivered out of order; it retries non-2xx responses, but only for a limited period. This function forwards synchronously and does **not** use a durable queue or persistent message-ID de-duplication. A `204` from this relay does not guarantee that the downstream CRM action completed — only that Zapier accepted the POST.

Before relying on it for business-critical automation:

1. Confirm LeadConnector's Add/Update behavior and map a stable Mindbody ID as a custom field if possible. Don't depend on names alone.
2. Review contact deduplication, opt-in/consent, and automation triggers. Do **not** send marketing messages just because a contact was created.
3. Add a durable queue and idempotency store keyed on `messageId` for stronger delivery guarantees (e.g., queue + database). A simple in-memory Set inside a Netlify Function does not work across instances.
4. Plan periodic reconciliation of Mindbody clients with the CRM; webhooks are not a historical backfill and can be missed during downtime.
5. Monitor Netlify function logs, Zapier task history, and Mindbody subscription status.

## Troubleshooting quick reference

| HTTP | Likely cause |
| --- | --- |
| `200` on `HEAD` | URL is ready for subscription validation |
| `405` on `GET` | Correct: only HEAD and POST are allowed |
| `503` on `POST` | Missing config or `FORWARD_TO_ZAPIER=false` |
| `401` on `POST` | Missing/wrong signature or signing key |
| `204` on `POST` | Matching event forwarded successfully **or** irrelevant event skipped; inspect Zapier sample and logs |
| `422` on `POST` | Matching event missing required schema / client ID |
| `502` on `POST` | Zapier rejected request or network delivery failed |

## References

- [Mindbody Webhooks API](https://developers.mindbodyonline.com/WebhooksDocumentation)
- [Netlify Functions](https://docs.netlify.com/build/functions/get-started/)
- [Netlify Environment Variables](https://docs.netlify.com/build/functions/environment-variables/)
- [Netlify CLI local development](https://docs.netlify.com/api-and-cli-guides/cli-guides/local-development/)
