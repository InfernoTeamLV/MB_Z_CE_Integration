# Project status

Current walkthrough: Step 4 of 10; 3 steps complete. Updated December 1, 2026
(America/Los_Angeles).

- Application: independent Mindbody relay at the repository root, separate from TNT.
- Integration branch: `feat/mindbody-coachengine-netlify-webhook`.
- Review: [draft PR #1](https://github.com/InfernoTeamLV/MB_Z_CE_Integration/pull/1)
  targets `main`; the integration has not been merged.
- Implemented: GET/HEAD health checks, signed POST validation, Site ID filtering,
  approved contact mapping, durable outbox, persistent deduplication, bounded
  retries, uncertain-delivery hold, payload retention and nonproduction forwarding guard.
- Verified locally: all 37 relay tests, source syntax/default checks, formatting,
  secret-pattern scan and dependency audit with zero reported vulnerabilities.
- Hosted endpoint checks passed using synthetic data: HEAD 200 with an empty body;
  unsigned POST 401; signed POST 503 with the exact body `Forwarding disabled`.
- Netlify is linked to `InfernoTeamLV/MB_Z_CE_Integration`. The user approved and
  published the initial `main` baseline deployment `6b0f61279586bad74edaa65f`.
  The initial baseline does not include the feature branch's durable relay.
- Netlify Database exists with production and feature-branch databases. The
  feature-branch metadata check returned false for `public.relay_events` before
  a Git-backed feature Deploy Preview was created. Migration verification remains open.
- Coach Engine: the user confirmed an existing published workflow links the exact
  waiver form submission to the existing `ihp waiver lead` tag and reports that it
  works. Broader tagging rules are deferred; this workflow was not changed.
- Delivery scope: Mindbody `client.created` will synchronize contact details;
  Coach Engine's waiver workflow owns waiver tagging.
- Current forwarding setting is false. No Zapier Catch Hook URL is configured in
  Netlify. No live Mindbody subscription, Zap publication or real forwarding was
  enabled during this walkthrough.
- Next: build the feature PR's Deploy Preview, verify its associated database has
  `relay_events`, and verify function discovery before proceeding to Zapier mapping.
- Before launch: verify actual Site ID/subscription key, production database and
  dispatcher behavior, contact matching, approved end-to-end tests, monitoring and
  recovery ownership. Production changes beyond the approved initial baseline need
  separate approval.
