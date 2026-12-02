# Safe Insomnia endpoint tests

Use synthetic contacts only. These tests do not activate Mindbody, publish a Zap,
change production configuration or contact the real Catch Hook.

## Full local flow with a mocked destination

1. From the relay directory with Node 24, run `npm ci --ignore-scripts`.
2. Run `npm run dev:synthetic` and leave it running. It binds to 127.0.0.1:8889,
   uses a persistent local PGlite database and substitutes all Zapier delivery.
3. Configure requests to `http://127.0.0.1:8889/.netlify/functions/mindbody-webhook`
   with Auth set to **No Auth**.
4. HEAD and GET, no body: expect **200** with an empty response.
5. POST with Content-Type `application/json` and `samples/client-created.json`
   as the raw body, without a signature: expect **401**.
6. Make a local environment file with `Copy-Item .env.example .env` only if one
   does not already exist. Keep the fake Site ID 12345 and key
   `local-testing-key-replace-me`. Do not change any real secret to run this test.
7. Run `npm run sign:sample`. Copy the printed `sha256=...` value to Insomnia's
   `X-Mindbody-Signature` header. Use the exact bytes of the sample file, including
   its trailing newline. Prefer selecting the file as the body if your Insomnia
   version supports it; do not let the editor reformat it.
8. Send the signed POST: expect **202 Accepted**. The terminal reports a synthetic
   sink acceptance within two seconds. No external HTTP request is made.
9. Send the identical request again: expect **202**, with no second sink acceptance.
   Restart the harness and repeat: the event remains deduplicated.
10. To repeat a new delivery, change `messageId` to a new synthetic ID, save a local
    sample under ignored `.local/`, and sign that exact file:
    `npm run sign:sample -- .local/another-client.json`.
11. Change `eventData.siteId` to 99999 and regenerate its signature: expect **204**.
12. Change only a byte of a correctly signed body without regenerating the
    signature: expect **401**. Sign invalid JSON: expect **400**. Reuse the same
    messageId with changed approved contact data and a new valid signature: **409**.

The harness always uses its documented fake key and ignores `.env` and real Netlify
configuration. The signer reads `.env`; keep its local key equal to the fake harness
key. A test signature is not a signing key, but treat signatures over real payloads
as replayable credentials and never paste them into logs or tickets.

## Real Netlify Dev, forwarding disabled

Run `npm run dev` (offline, port 8888), then in a second terminal run
`npm run db:migrate:local`. Use the same endpoint path with port 8888.

With .env.example's synthetic settings: HEAD and GET → 200, unsigned POST → 401,
valid signed relevant POST → **503 Forwarding disabled**. No event is queued or
forwarded. Netlify development contexts always disable forwarding in the adapter.

## Deployed preview, forwarding disabled

After a preview is separately approved and deployed, use
`https://YOUR-PREVIEW.netlify.app/.netlify/functions/mindbody-webhook`.
HEAD must return 200. With no signing configuration, POST returns 503. With
synthetic key / site variables in the Functions scope, unsigned POST returns 401
and signed relevant POST returns 503. Preview forwarding is forcibly disabled.
Do not enter a real Catch Hook or signing secret for these preview tests.

The automated suite (`npm test`) verifies successful approved-field delivery,
persistent deduplication, storage failures, retry backoff and limits, unexpected
responses, and uncertain delivery recovery without any production automation.
