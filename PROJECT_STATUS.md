# Integration status

Updated December 3, 2026, America/Los_Angeles.

## Active objective

**New client intake (Coach Engine) -> Zapier -> Netlify -> Mindbody Site 21712.**

Create or match a studio client profile only. The existing **Inferno Liability
waiver** automation and **ihp waiver lead** tag remain in place. The approved
mapping uses the same provided phone number for HomePhone and MobilePhone.

| Guided step                                                    | State                                |
| -------------------------------------------------------------- | ------------------------------------ |
| 1. Confirm source form and profile-only result                 | PASS                                 |
| 2. Inspect required fields and resolve the source form gaps    | PASS                                 |
| 3. Implement the isolated, disabled-by-default backend         | PASS (local implementation verified) |
| 4. Verify the local synthetic flow in Insomnia                 | PASS (user verified in Insomnia)     |
| 5. Review GitHub changes and prepare a disabled deployment     | PASS (disabled preview verified)     |
| 6. Integrate the existing workflow with a helper and draft Zap | In progress: helper preparation      |
| 7. Approve and verify a bounded synthetic end-to-end test      | Pending                              |
| 8. Review operational readiness and approve production launch  | Pending                              |

## Verified source requirements

The user confirmed required first/last names, email, phone, birth date, emergency
contact name/phone and participant signature in **New client intake**.

A read-only API request for Site 21712 returned AddressLine1, State, City,
PostalCode, HomePhone, BirthDate and MobilePhone as required fields. FirstName
and LastName are always required by AddClient. The user then saved the form with
the four address fields individually required and confirmed the preview.

The worker will recheck required fields with the staff token before creation,
because staff/business-mode requirements can differ from an earlier check.

## Local implementation

Repository: **InfernoTeamLV/MB_Z_CE_Integration**.
Branch: **codex/coachengine-mindbody-intake**, based on merged main **8156382**.

The implementation was committed and pushed as **3c8a391**. It is under review in
[draft PR #2](https://github.com/InfernoTeamLV/MB_Z_CE_Integration/pull/2) and has a
Git-backed Deploy Preview. It has not been merged or deployed to production.
The preview migration and both intake_jobs/relay_events tables were verified.
No real Mindbody API call or profile creation has been performed by these tests.
Actual staff access and production source IDs remain to be configured privately.

The intake has its own authenticated receiver, scheduled worker, maintenance
function, **intake_jobs** migration, phone/address mapping and SQL idempotency.
Test tooling includes a network-free local lab and an explicitly separate
vendor-validation script that always sends AddClient **Test:true**.

See [the intake guide](docs/INTAKE_INTEGRATION.md) for security, limits and recovery.

## Local verification

- Node 24: npm run check passed, including formatting, syntax/default checks and
  all 79 tests (37 reverse-relay, 34 intake, 8 Zapier conversion), including secret-safe diagnostics.
- npm run security:check passed; npm audit reported zero vulnerabilities.
- All six Netlify functions packaged for nodejs24.x with the expected schedules.
  Bundle inspection found no private environment or Netlify state files.
- Loopback HTTP checks passed: HEAD 200, unsigned POST 401, valid POST 202,
  duplicate 202, wrong source/missing address 422 and changed contact data 409.
- The synthetic worker produced one mock profile, cleared its contact payload,
  and retained one profile after the duplicate. No external HTTP was used.
- Existing reverse code/functions/migration and the TNT checkout were preserved.

The user also completed the guided local Insomnia checks: HEAD 200, unsigned
POST 401, authorized POST 202, one created synthetic profile with payload cleared,
no additional profile after an identical duplicate, wrong-form POST 422,
missing-address POST 422 and changed-contact POST 409. The final status still
showed one profile, one created job and payload_cleared=true.

These verify the local synthetic flow. Actual staff permissions, production
migrations and real vendor behavior remain pending.

## Preview checkpoint

Step 5 PASS. Draft PR #2 remains unmerged. GitHub checks passed, all six functions
deployed with Node 24, preview HEAD returned 200, and both intake_jobs and
relay_events table-existence checks returned true. Both integration switches
remain false.

An initial receiver configuration 503 was diagnosed as an invalid
COACHENGINE_INTAKE_SECRET through field-name-only admin logging. The local file
was verified as 64 hexadecimal characters with no whitespace. The user replaced
the Deploy Previews secret value, redeployed, and confirmed:

- Unsigned POST: **401 Unauthorized**.
- Authorized synthetic POST: **503 Mindbody client creation disabled**.

The disabled guard blocks the authorized request before queueing or Mindbody API
access. No real profile has been created by this intake.

Verified preview: **6b10e3ebee87053b85c19d87**, database branch
**codex/coachengine-mindbody-intake**. These checks cover source commit
**4e8b0f6**. Keep PR #2 in draft.

Step 6 is in progress. The user created a new draft Zap named
**IHP | Coach Engine to Mindbody | Intake**, with Catch Hook URL visible.
The established **Inferno Liability waiver** workflow is the source; preserve its
existing actions and message contents.

Verified existing order: Form Submitted (New client intake) -> add ihp waiver lead
-> assign user -> New Studio Client bell notification -> wait one minute ->
welcome SMS -> wait 90 minutes -> experience/review SMS.

The user explicitly chose to apply the existing **first class done** tag
immediately on waiver submission. Add it alongside the existing initial tag;
this is the user's waiver-submission rule, not a verified attendance signal.
Tags stay in Coach Engine and are outside the Mindbody intake JSON contract.

Plan one native **Add to Workflow** handoff after the bell notification and
before the first wait. It will enroll a small helper that sends the curated
Custom Webhook to the new Catch Hook. The helper needs no Form Submitted trigger.
Keeping external webhook retries in the helper protects the existing SMS path.
Validate the handoff and failure behavior before approved publication.

The user confirmed **IHP | Mindbody Profile Sync | Helper** is saved as Draft.
Its **Send intake to Zapier** Custom Webhook and curated Raw Body persist after
reopening. It has no form trigger and has not been linked to the live workflow.
The actual source identifiers and account-specific body template are in ignored
.local files; the public form's emergency-contact merge keys were verified
without submitting the form.

A paste-ready Code by Zapier conversion step is prepared locally. It handles
English-month/US/ISO dates without timezone shifts, validates phone formats and
serializes approved fields with JSON.stringify. The user explicitly approved
defaulting ten-digit North American client/emergency numbers to +1. Existing
international +country codes are preserved; an existing leading 1 gains +.
Malformed and ambiguous unprefixed input is rejected rather than guessed.

The user manually sent the prepared .local/zapier-intake-synthetic.json from
Insomnia to the new Catch Hook and confirmed HTTP 200, a captured Zapier record,
and the expected test-client@example.com address. This was a synthetic
trigger-capture test; it did not invoke the Coach Engine helper or test the
helper's actual merge substitution/JSON escaping. Those remain controlled checks.

The user configured Step 2's synthetic-email filter and confirmed both results:
the different email was blocked, the original sample was restored, and the
original test email continued. The filter condition remains the literal
test-client@example.com.

Next checkpoint: add Step 3, Code by Zapier -> Run JavaScript, using the updated
zapier/normalize-intake.cjs and map the 15 documented Input Data keys.
The Zap/helper remain Draft. No changes to the live waiver workflow, new tag
application, publishing or Mindbody profile creation were performed here.

Guidance preference: name the website/app and exact workflow, Zap, request or
file at every checkpoint; keep each reply concise and verify specific results.

## Preserved reverse flow

The previously tested reverse relay was merged by the user and remains intact.
The controlled test produced one successful Zap run and one unchanged Customer,
with mindbody and mindbody lead tags, Source Mindbody and DND On.

The repeated identical event returned 202 and logged a duplicate, without another
Zap run or contact. Its production database row survived redeployment, showed
delivered, attempts=1 and payload cleared.

The user confirmed shutdown: forwarding=false in all contexts, published main,
reverse Zap Off, and a signed POST returning 503 Forwarding disabled.
The Mindbody event subscription stays PendingActivation. Those results verify
the reverse flow, not creation of a Mindbody profile from Coach Engine.

Historical pre-merge notes are preserved in
[LEGACY_SETUP_CHECKPOINT.md](docs/LEGACY_SETUP_CHECKPOINT.md).
