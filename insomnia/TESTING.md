# Test the Netlify receiver in Insomnia

These are tests for **Netlify**, not the existing Mindbody REST API or direct Zapier Catch Hook.

## 1 — HEAD test (works without configuration)

- Method: `HEAD`
- URL: `https://YOUR-NETLIFY-PROJECT.netlify.app/.netlify/functions/mindbody-webhook`
- Body: None
- Auth: No Auth
- Expected: `200 OK`

If running locally with `npm run dev`, use:

`http://localhost:8888/.netlify/functions/mindbody-webhook`

## 2 — GET test

- Method: `GET`
- Same URL
- Expected: `405 Method Not Allowed`

## 3 — Unsigned POST test

- Method: `POST`
- Header Name: `Content-Type`
- Header Value: `application/json`
- Body: `Raw` → paste contents of `samples/client-created.json`
- Expected: `401 Invalid signature` **once the signing-key and site-ID environment variables exist**.
- If the variables aren't configured yet, expected: `503` (safe fail-closed behavior).

## 4 — Valid signed POST while forwarding is OFF

1. Set up local `.env` using `.env.example` and retain fake test key / matching site ID 12345.
2. Run `npm run sign:sample` in the VS Code terminal.
3. In Insomnia, set Body → **Raw**, then paste the **exact contents** of `samples/client-created.json`.
4. Add `Content-Type = application/json`.
5. Add `X-Mindbody-Signature = sha256=...` using the signature printed by the script.
6. Use your *local* Netlify Dev URL.
7. Click Send. Expected: **503 Forwarding disabled**.

**Important:** The signature covers the exact request bytes, including spaces and trailing line breaks. If Insomnia reformats the body, the signature will be invalid. Regenerate the signature for the exact body being sent.

## 5 — Valid signed POST with test forwarding enabled

Only after confirming Zapier's contact action points to the correct test CRM sub-account, and no automatic messages will fire:

- Set `ZAPIER_CATCH_HOOK_URL` to your private Catch Hook URL.
- Set `FORWARD_TO_ZAPIER=true` locally. Restart Netlify Dev.
- Resend the signed test payload with an email you control (update/sign again).
- Expected: `204 No Content`; verify the sample appeared in Zapier.

**Do not use real client data in tests.** Do not enable a real Mindbody subscription until the CRM mapping and downstream workflows are reviewed.
