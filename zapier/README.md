# Zapier intake conversion

This is the draft Code by Zapier action for the new Coach Engine -> Mindbody Zap.
Paste normalize-intake.cjs into a JavaScript code action. It is a paste-ready
function body, not a standalone Node application. It has no dependencies,
network calls, credentials or logging. It uses JavaScript supported by Node 22,
the currently documented Code by Zapier runtime; local tests use the repo's Node 24.

Map these case-sensitive Input Data keys from the Catch Hook:

| Input Data key          | Catch Hook field path         |
| ----------------------- | ----------------------------- |
| schema_version          | schemaVersion                 |
| location_id             | locationId                    |
| form_id                 | formId                        |
| contact_id              | contact.id                    |
| first_name              | contact.firstName             |
| last_name               | contact.lastName              |
| email                   | contact.email                 |
| phone                   | contact.phone                 |
| birth_date              | contact.birthDate             |
| address_line1           | contact.addressLine1          |
| city                    | contact.city                  |
| state                   | contact.state                 |
| postal_code             | contact.postalCode            |
| emergency_contact_name  | contact.emergencyContactName  |
| emergency_contact_phone | contact.emergencyContactPhone |

Optional country can be mapped if it is a two-letter ISO code. The current
curated source template omits it. Account-specific IDs and Catch Hook URLs stay
in private settings, not in this file.

The action returns one object containing payload_json. Use that value as the
entire raw JSON body of the later authenticated Netlify POST. Do not return an
array, wrap the JSON string in another JSON object, or concatenate unescaped
contact values into that later request.

Dates accept YYYY-MM-DD, US month/day/year, and English month names such as
Jan 1, 1990. Invalid/future dates are rejected instead of replaced with today.
Phone punctuation is removed. The user approved a +1 default for ten-digit
North American numbers, applied to both client and emergency-contact phones.
Eleven-digit numbers already beginning with country code 1 gain the + prefix;
existing international +country codes are preserved. Other unprefixed numbers,
extensions and malformed North American formats are rejected. This is format
validation, not a carrier or phone-ownership lookup.
[North American format reference](https://nanpa.com/about).

Emergency name/phone are required in this source conversion because the actual
intake form requires them, even though the backend permits their omission for
other callers. Only approved fields are serialized. Coach Engine tags,
signatures, health details and messaging consent are not forwarded.

Planned draft order: Catch Hook -> synthetic-email filter -> Code by Zapier ->
authenticated Webhooks POST to Netlify. Keep publication and real Mindbody
creation disabled until the separate approval checkpoints.

Pending controlled checks include the real helper's merge substitution/JSON
escaping, real source date/phone formats, and source-ID alignment in Netlify.
A synthetic request sent directly from Insomnia tests Catch Hook capture only;
it does not prove the Coach Engine helper has rendered its variables correctly.

Local checks: node --test tests/zapier-normalize.test.mjs, then npm run check.
