# Project status

Current walkthrough: Step 8 of 10; 7 steps complete. Updated December 1, 2026
(America/Los_Angeles).

- Application: independent Mindbody relay, separate from TNT.
- Integration branch: `feat/mindbody-coachengine-netlify-webhook`.
- Review: [PR #1](https://github.com/InfernoTeamLV/MB_Z_CE_Integration/pull/1)
  targets `main`. The feature has not been merged or published to production.
- Implemented: GET/HEAD health checks, signed POST validation, Site ID filtering,
  approved contact mapping, durable outbox, persistent deduplication, bounded
  retries, uncertain-delivery hold, payload retention and nonproduction forwarding guard.
- Automated verification: 37 synthetic tests pass; formatting, source/default and
  secret-pattern checks pass; dependency audit reports zero vulnerabilities.
- Git-backed preview `6b0f63e17e18863e7202c668` is ready. Netlify reports the
  outbox migration applied to `feat/mindbody-coachengine-netlify-webhook`; the user
  confirmed `public.relay_events` exists through a read-only SQL check.
- All three hosted functions use Node 24, runtime API v2. Dispatcher and maintenance
  schedules are discovered. Preview HEAD returns 200, unsigned POST 401 and signed
  synthetic POST 503 with the exact body `Forwarding disabled`.
- Production currently serves the approved original `main` baseline deployment
  `6b0f61279586bad74edaa65f`, which does not include the durable feature relay.
- Coach Engine's existing published waiver workflow links the exact waiver form to
  `ihp waiver lead`. The user reports it works; it was not changed.
- Zapier remains Draft. Its action maps approved webhook fields to LeadConnector
  Add/Update Contact, source Mindbody, tag Mindbody Lead, Mark as Lead false.
- The user ran one controlled update on a synthetic, email-matched contact with
  outbound DND enabled. Result: one Customer remained, original `mindbody` tag
  survived, `mindbody lead` was added, and outbound DND stayed on.
- Contact matching: duplicates disabled, primary email, no secondary matching field.
  Phone-only handling and new-contact creation still require end-to-end verification.
- The user confirmed the real Mindbody Site ID is `21712`. The read-only Webhooks
  subscription request returned 200 with no subscriptions. A `client.created`
  subscription POST is prepared in Insomnia but has not been sent.
- Hosted forwarding remains false and no Zapier Catch Hook URL is configured.
  Netlify Site ID remains the synthetic `12345` in all contexts. Production must
  be scoped to `21712` while previews retain `12345`.
- Pending approval: merge the reviewed feature PR and deploy it with forwarding
  disabled; configure production Site ID; then verify the stable endpoint and
  production migration before requesting approval to create a pending subscription.
- Before launch: save the subscription's returned signing key securely; complete
  approved end-to-end tests, new-contact/missing-email cases, production dispatch
  verification, monitoring and recovery ownership. Publishing the Zap, activating
  Mindbody subscriptions and enabling forwarding remain separate approval gates.
