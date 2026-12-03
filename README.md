# Inferno Hot Pilates intake integration

Primary flow:

**Coach Engine New client intake -> Zapier -> Netlify -> Mindbody studio profile**

The existing **Inferno Liability waiver** workflow stays in place. The new intake
backend is separate from the previously tested Mindbody-to-Coach-Engine relay.

Start with the [intake integration guide](docs/INTAKE_INTEGRATION.md) for the input
contract, server-only credentials, local Insomnia lab, deployment and review rules.
Use [PROJECT_STATUS.md](PROJECT_STATUS.md) for the current guided checkpoint.

## Local development

Use the supported **Node 24** runtime and **npm 11+**.

    npm ci --ignore-scripts
    npm run dev:intake:synthetic

The network-free intake lab listens on **127.0.0.1:8890** and substitutes Mindbody.
Its synthetic fixture is [samples/coachengine-intake.json](samples/coachengine-intake.json).

    npm run check
    npm run security:check

No new dependency is required. The PostgreSQL-compatible test engine is an existing
development dependency. Netlify Functions remain outside the static publish folder.

## Safety and current limits

- **MINDBODY_CLIENT_CREATION_ENABLED=false** by default and forced off outside Production.
- The receiver uses an independent bearer secret and validates the source location/form.
- The agreed single phone value populates both Mindbody HomePhone and MobilePhone.
- Studio profile creation does not transfer passwords, signatures or marketing opt-ins.
- Existing matches are linked without overwriting Mindbody records.
- Conflicts and uncertain creation results require review; creation POSTs are not replayed.
- The scheduled worker initially handles one job per minute. Verify peak volume before launch.
- Live profiles, production deployments and automation publishing require approval.

The intake implementation and migration are in draft PR #2. The disabled Deploy
Preview has passed its hosted checks; production deployment and real Mindbody
creation remain pending. Automated implementation tests use synthetic data and
mocked HTTP.

## Preserved reverse relay

The older flow **Mindbody -> Netlify -> Zapier -> Coach Engine** remains intact.
Its receiver is **mindbody-webhook**, its table is **relay_events**, and its switch
is **WEBHOOK_FORWARDING_ENABLED**. Keep that switch false and the reverse Zap Off.
The pending Mindbody webhook subscription is unnecessary for the primary intake flow.

- [Reverse relay reference](docs/LEGACY_REVERSE_RELAY.md)
- [Reverse deployment guide](docs/DEPLOYMENT.md)
- [Reverse verification guide](docs/VERIFICATION.md)
- [Historical setup checkpoint](docs/LEGACY_SETUP_CHECKPOINT.md)
