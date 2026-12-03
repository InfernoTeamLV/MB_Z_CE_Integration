// Paste this file into a Code by Zapier JavaScript action.
// Map the documented Input Data keys; no credentials or network access belong here.
const incoming = inputData;
if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
  throw new Error("Invalid intake input");
}

function invalid(field) {
  throw new Error("Missing or invalid intake field: " + field);
}

function text(field, max, optional = false) {
  const value = incoming[field];
  if (optional && (value == null || value === "")) return "";
  if (
    typeof value !== "string" ||
    value.length > max ||
    /[\u0000-\u001f\u007f]/.test(value) ||
    !value.trim()
  )
    invalid(field);
  return value.trim();
}

function identifier(field) {
  const value = text(field, 100);
  if (!/^[A-Za-z0-9_-]{3,100}$/.test(value)) invalid(field);
  return value;
}

function phone(field, optional = false) {
  const value = text(field, 40, optional);
  if (!value) return "";
  let normalized = value.replace(/[ ().-]/g, "");
  const national = /^[2-9]\d{2}[2-9]\d{6}$/;
  // User-approved +1 default for ten-digit North American input.
  if (national.test(normalized)) normalized = "+1" + normalized;
  else if (/^1[2-9]\d{2}[2-9]\d{6}$/.test(normalized)) normalized = "+" + normalized;
  if (
    !/^\+[1-9]\d{6,14}$/.test(normalized) ||
    (normalized.startsWith("+1") && !national.test(normalized.slice(2)))
  )
    invalid(field);
  return normalized;
}

function calendarDate(field) {
  const value = text(field, 40);
  let year, month, day;
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) [, year, month, day] = match;
  else if ((match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value))) {
    [, month, day, year] = match;
  } else {
    const months = {
      jan: 1,
      january: 1,
      feb: 2,
      february: 2,
      mar: 3,
      march: 3,
      apr: 4,
      april: 4,
      may: 5,
      jun: 6,
      june: 6,
      jul: 7,
      july: 7,
      aug: 8,
      august: 8,
      sep: 9,
      sept: 9,
      september: 9,
      oct: 10,
      october: 10,
      nov: 11,
      november: 11,
      dec: 12,
      december: 12
    };
    match = /^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(value);
    if (!match || !Object.hasOwn(months, match[1].toLowerCase())) invalid(field);
    month = months[match[1].toLowerCase()];
    day = match[2];
    year = match[3];
  }
  const date =
    String(year).padStart(4, "0") +
    "-" +
    String(month).padStart(2, "0") +
    "-" +
    String(day).padStart(2, "0");
  const parsed = new Date(date + "T00:00:00.000Z");
  if (
    Number(year) < 1 ||
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date ||
    date > new Date().toISOString().slice(0, 10)
  )
    invalid(field);
  return date;
}

if (incoming.schema_version !== "1" && incoming.schema_version !== 1) {
  invalid("schema_version");
}
const email = text("email", 254).toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) invalid("email");
const country = text("country", 2, true).toUpperCase();
if (country && !/^[A-Z]{2}$/.test(country)) invalid("country");

const payload = {
  schemaVersion: 1,
  locationId: identifier("location_id"),
  formId: identifier("form_id"),
  contact: {
    id: identifier("contact_id"),
    firstName: text("first_name", 200),
    lastName: text("last_name", 200),
    email,
    phone: phone("phone"),
    birthDate: calendarDate("birth_date"),
    addressLine1: text("address_line1", 200),
    city: text("city", 100),
    state: text("state", 100),
    postalCode: text("postal_code", 30),
    ...(country ? { country } : {}),
    emergencyContactName: text("emergency_contact_name", 200),
    emergencyContactPhone: phone("emergency_contact_phone")
  }
};

// A single object avoids Zapier fan-out. JSON.stringify safely encodes values.
// This validates and serializes data only; Netlify enforces source authorization.
return { payload_json: JSON.stringify(payload) };
