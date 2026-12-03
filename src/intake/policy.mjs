import { createHash } from "node:crypto";

export const MAX_INTAKE_BYTES = 64 * 1024;
export const INTAKE_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'"
};

export function reply(status, message = "") {
  return new Response(message || null, {
    status,
    headers: {
      ...INTAKE_HEADERS,
      ...(status === 405 ? { Allow: "GET, HEAD, POST" } : {}),
      ...(status === 503 ? { "Retry-After": "60" } : {})
    }
  });
}

export function validSite(value) {
  return (
    typeof value === "string" &&
    /^-?\d+$/.test(value) &&
    Number.isSafeInteger(Number(value)) &&
    Number(value) !== 0
  );
}

export const sourceId = (value) =>
  typeof value === "string" && /^[A-Za-z0-9_-]{3,100}$/.test(value);

export const secretValue = (value) =>
  typeof value === "string" && /^[\x21-\x7e]{32,256}$/.test(value);

export const credential = (value) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= 2048 &&
  !/[\u0000-\u001f\u007f]/.test(value);

export function receiverConfigurationIssues(env) {
  return [
    ["MINDBODY_SITE_ID", validSite],
    ["COACHENGINE_LOCATION_ID", sourceId],
    ["COACHENGINE_INTAKE_FORM_ID", sourceId],
    ["COACHENGINE_INTAKE_SECRET", secretValue]
  ]
    .filter(([key, validate]) => !validate(env[key]))
    .map(([key]) => key);
}

export function receiverConfigured(env) {
  return receiverConfigurationIssues(env).length === 0;
}

export function mindbodyConfigured(env) {
  return (
    validSite(env.MINDBODY_SITE_ID) &&
    credential(env.MINDBODY_API_KEY) &&
    credential(env.MINDBODY_STAFF_USERNAME) &&
    credential(env.MINDBODY_STAFF_PASSWORD)
  );
}

const object = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const onlyKeys = (value, allowed) =>
  Object.keys(value).every((key) => allowed.includes(key));

function text(value, max, required = true) {
  if (value == null || value === "") return required ? null : "";
  if (
    typeof value !== "string" ||
    value.length > max ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    return null;
  const result = value.trim();
  return required && !result ? null : result;
}

export function phone(value) {
  const clean = text(value, 40);
  if (!clean) return null;
  const normalized = clean.replace(/[ ().-]/g, "");
  return /^\+[1-9]\d{6,14}$/.test(normalized) ? normalized : null;
}

export function birthDate(value, now = new Date()) {
  if (typeof value !== "string") return null;
  let year, month, day;
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) [, year, month, day] = match;
  else {
    match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
    if (!match) return null;
    [, month, day, year] = match;
  }
  if (Number(year) < 1) return null;
  const date = year + "-" + month + "-" + day;
  const parsed = new Date(date + "T00:00:00.000Z");
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date ||
    date > now.toISOString().slice(0, 10)
  )
    return null;
  return date;
}

export function validateIntake(input, env, now = new Date()) {
  if (
    !object(input) ||
    !onlyKeys(input, ["schemaVersion", "locationId", "formId", "contact"]) ||
    input.schemaVersion !== 1 ||
    !object(input.contact) ||
    !sourceId(input.contact.id)
  )
    return { error: "Invalid intake envelope" };
  if (
    input.locationId !== env.COACHENGINE_LOCATION_ID ||
    input.formId !== env.COACHENGINE_INTAKE_FORM_ID
  )
    return { error: "Source location or form is not allowed" };

  const supplied = input.contact;
  if (
    !onlyKeys(supplied, [
      "id",
      "firstName",
      "lastName",
      "email",
      "phone",
      "birthDate",
      "addressLine1",
      "city",
      "state",
      "postalCode",
      "country",
      "emergencyContactName",
      "emergencyContactPhone"
    ])
  )
    return { error: "Unapproved contact fields" };

  const contact = {
    id: supplied.id,
    firstName: text(supplied.firstName, 200),
    lastName: text(supplied.lastName, 200),
    email: text(supplied.email, 254)?.toLowerCase() ?? null,
    phone: phone(supplied.phone),
    birthDate: birthDate(supplied.birthDate, now),
    addressLine1: text(supplied.addressLine1, 200),
    city: text(supplied.city, 100),
    state: text(supplied.state, 100),
    postalCode: text(supplied.postalCode, 30),
    country: text(supplied.country, 2, false),
    emergencyContactName: text(supplied.emergencyContactName, 200, false),
    emergencyContactPhone: supplied.emergencyContactPhone
      ? phone(supplied.emergencyContactPhone)
      : ""
  };
  const invalidField = Object.entries(contact).find(([, value]) => value === null);
  if (invalidField) return { error: "Missing or invalid field: " + invalidField[0] };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email))
    return { error: "Missing or invalid contact fields" };
  if (contact.country) {
    if (!/^[A-Za-z]{2}$/.test(contact.country))
      return { error: "Country must be a two-letter code" };
    contact.country = contact.country.toUpperCase();
  }
  return {
    payload: {
      schemaVersion: 1,
      locationId: input.locationId,
      formId: input.formId,
      contact
    }
  };
}

export const hash = (value) => createHash("sha256").update(value, "utf8").digest("hex");

export function intakeKeys(payload, site) {
  return {
    intakeKey: hash(
      "intake:" + site + ":" + payload.locationId + ":" + payload.contact.id
    ),
    emailKey: hash("intake-email:" + site + ":" + payload.contact.email),
    payloadHash: hash(JSON.stringify(payload))
  };
}

// This creates an individual studio profile, never a consumer login or a waiver.
export function clientBody(payload, test = false) {
  const contact = payload.contact;
  return {
    FirstName: contact.firstName,
    LastName: contact.lastName,
    Email: contact.email,
    BirthDate: contact.birthDate + "T00:00:00Z",
    AddressLine1: contact.addressLine1,
    City: contact.city,
    State: contact.state,
    PostalCode: contact.postalCode,
    HomePhone: contact.phone,
    MobilePhone: contact.phone,
    ...(contact.country ? { Country: contact.country } : {}),
    ...(contact.emergencyContactName
      ? { EmergencyContactInfoName: contact.emergencyContactName }
      : {}),
    ...(contact.emergencyContactPhone
      ? { EmergencyContactInfoPhone: contact.emergencyContactPhone }
      : {}),
    Test: test,
    SendAccountEmails: false,
    SendScheduleEmails: false,
    SendPromotionalEmails: false,
    SendAccountTexts: false,
    SendScheduleTexts: false,
    SendPromotionalTexts: false
  };
}

export function supportedRequirements(fields, payload) {
  const body = clientBody(payload);
  return fields.every((field) => {
    if (field === "EmergContact")
      return [
        "EmergencyContactInfoName",
        "EmergencyContactInfoPhone",
        "EmergencyContactInfoEmail",
        "EmergencyContactInfoRelationship"
      ].every((name) => typeof body[name] === "string" && body[name].trim());
    return (
      Object.hasOwn(body, field) &&
      typeof body[field] === "string" &&
      Boolean(body[field].trim())
    );
  });
}
