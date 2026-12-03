import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateIntake } from "../src/intake/policy.mjs";

// Execute our trusted paste-ready source in the same inputData/return shape as Zapier.
const code = readFileSync(
  new URL("../zapier/normalize-intake.cjs", import.meta.url),
  "utf8"
);
const convert = new Function("inputData", code);
const env = {
  COACHENGINE_LOCATION_ID: "synthetic-location",
  COACHENGINE_INTAKE_FORM_ID: "synthetic-intake-form"
};
const fixture = () => ({
  schema_version: "1",
  location_id: env.COACHENGINE_LOCATION_ID,
  form_id: env.COACHENGINE_INTAKE_FORM_ID,
  contact_id: "synthetic-contact-001",
  first_name: "Test",
  last_name: "Client",
  email: "TEST-CLIENT@example.com",
  phone: "+1 (702) 555-0123",
  birth_date: "Jan 1, 1990",
  address_line1: "123 Synthetic Street",
  city: "Las Vegas",
  state: "NV",
  postal_code: "89101",
  emergency_contact_name: "Test Emergency Contact",
  emergency_contact_phone: "+1 (702) 555-0124"
});
const payload = (input) => {
  const output = convert(input);
  assert.deepEqual(Object.keys(output), ["payload_json"]);
  return JSON.parse(output.payload_json);
};

test("Zapier conversion produces one JSON object accepted by the existing receiver contract", () => {
  const result = payload(fixture());
  assert.equal(result.contact.email, "test-client@example.com");
  assert.equal(result.contact.phone, "+17025550123");
  assert.equal(result.contact.emergencyContactPhone, "+17025550124");
  assert.equal(result.contact.birthDate, "1990-01-01");
  assert.equal(validateIntake(result, env).error, undefined);
});

test("Zapier date conversion preserves calendar dates without locale/timezone parsing", () => {
  for (const [input, expected] of [
    ["1990-01-01", "1990-01-01"],
    ["1/1/1990", "1990-01-01"],
    ["02/29/2000", "2000-02-29"],
    ["January 1, 1990", "1990-01-01"],
    ["Feb. 29 2000", "2000-02-29"],
    ["sept 3, 1980", "1980-09-03"]
  ]) {
    const result = payload({ ...fixture(), birth_date: input });
    assert.equal(result.contact.birthDate, expected);
  }
  for (const value of [
    "02/29/1900",
    "Feb 30, 2000",
    "2999-01-01",
    "1990-01-01T23:00:00-08:00",
    "13/01/1990",
    "Januar 3, 1990",
    "0000-01-01"
  ]) {
    assert.throws(() => payload({ ...fixture(), birth_date: value }), {
      message: "Missing or invalid intake field: birth_date"
    });
  }
});

test("Zapier applies the approved +1 default to both phone fields", () => {
  for (const field of ["phone", "emergency_contact_phone"]) {
    for (const value of [
      "7025550123",
      "(702) 555-0123",
      "17025550123",
      "1 (702) 555-0123",
      "+17025550123"
    ]) {
      const result = payload({ ...fixture(), [field]: value });
      const actual =
        field === "phone" ? result.contact.phone : result.contact.emergencyContactPhone;
      assert.equal(actual, "+17025550123");
      assert.equal(validateIntake(result, env).error, undefined);
    }
  }
});

test("Zapier phone conversion preserves international prefixes and rejects malformed input", () => {
  assert.equal(
    payload({ ...fixture(), phone: "+44 20 7946 0000" }).contact.phone,
    "+442079460000"
  );
  for (const field of ["phone", "emergency_contact_phone"]) {
    for (const value of [
      "702555012",
      "0125550123",
      "1234567890",
      "7021550123",
      "442079460000",
      "+1702555012",
      "+1 702 555 0123 ext 9",
      ""
    ]) {
      assert.throws(() => payload({ ...fixture(), [field]: value }), {
        message: "Missing or invalid intake field: " + field
      });
    }
  }
});

test("Zapier JSON output escapes quotes and backslashes and excludes unapproved fields", () => {
  const input = {
    ...fixture(),
    first_name: 'Test "Quoted"',
    emergency_contact_name: "Test \\ Contact",
    signature: "not-forwarded",
    health_limitations: "not-forwarded",
    tags: ["first class done"],
    signing_key: "not-forwarded"
  };
  const result = payload(input);
  assert.equal(result.contact.firstName, input.first_name);
  assert.equal(result.contact.emergencyContactName, input.emergency_contact_name);
  assert.equal(validateIntake(result, env).error, undefined);
  for (const forbidden of ["signature", "health_limitations", "tags", "signing_key"]) {
    assert.equal(JSON.stringify(result).includes(forbidden), false);
  }
});

test("Zapier errors identify only a fixed field name and never echo the invalid value", () => {
  const secret = "private-invalid-value";
  for (const [field, value] of [
    ["schema_version", secret],
    ["contact_id", secret + "!"],
    ["email", secret],
    ["first_name", secret + "\n"],
    ["emergency_contact_phone", secret]
  ]) {
    assert.throws(() => payload({ ...fixture(), [field]: value }), {
      message: "Missing or invalid intake field: " + field
    });
  }
  assert.equal(code.includes("console."), false);
});

test("Zapier preserves postal-code leading zeroes and only accepts optional ISO country codes", () => {
  const result = payload({ ...fixture(), postal_code: "02108", country: "us" });
  assert.equal(result.contact.postalCode, "02108");
  assert.equal(result.contact.country, "US");
  assert.equal(validateIntake(result, env).error, undefined);
  assert.throws(() => payload({ ...fixture(), country: "USA" }), {
    message: "Missing or invalid intake field: country"
  });
});

test("Zapier rejects missing required source mappings and malformed envelopes", () => {
  for (const input of [undefined, null, [], "input"]) {
    assert.throws(() => convert(input), { message: "Invalid intake input" });
  }
  for (const field of Object.keys(fixture())) {
    const input = fixture();
    delete input[field];
    assert.throws(() => payload(input), {
      message: "Missing or invalid intake field: " + field
    });
  }
});
