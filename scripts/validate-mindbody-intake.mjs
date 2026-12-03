import { readFile } from "node:fs/promises";
import { createMindbodyApi, MindbodyError } from "../src/intake/mindbody.mjs";
import { validateIntake, supportedRequirements } from "../src/intake/policy.mjs";

// Explicit opt-in vendor validation: this tool ALWAYS uses AddClient Test:true.
// It never enables the hosted worker, inserts a queue job or creates a profile.
try {
  const input = JSON.parse(
    await readFile(
      new URL("../samples/coachengine-intake.json", import.meta.url),
      "utf8"
    )
  );
  const expected = {
    firstName: "Test",
    lastName: "Client",
    email: "test-client@example.com",
    phone: "+17025550123",
    birthDate: "1990-01-01",
    addressLine1: "123 Synthetic Street",
    city: "Las Vegas",
    state: "NV",
    postalCode: "89101",
    country: "US",
    emergencyContactName: "Test Emergency Contact",
    emergencyContactPhone: "+17025550124"
  };
  for (const [key, value] of Object.entries(expected)) {
    if (input?.contact?.[key] !== value) throw new Error("Synthetic fixture changed");
  }
  const env = {
    MINDBODY_SITE_ID: process.env.MINDBODY_SITE_ID,
    MINDBODY_API_KEY: process.env.MINDBODY_API_KEY,
    MINDBODY_STAFF_USERNAME: process.env.MINDBODY_STAFF_USERNAME,
    MINDBODY_STAFF_PASSWORD: process.env.MINDBODY_STAFF_PASSWORD,
    COACHENGINE_LOCATION_ID: input.locationId,
    COACHENGINE_INTAKE_FORM_ID: input.formId
  };
  const parsed = validateIntake(input, env);
  if (parsed.error) throw new Error("Invalid synthetic fixture");
  const api = createMindbodyApi(env);
  const fields = await api.requiredFields();
  if (!supportedRequirements(fields, parsed.payload))
    throw new Error("Required fields need mapping review");
  await api.create(parsed.payload, { test: true });
  console.log(
    JSON.stringify({ validated: true, testMode: true, requiredFields: fields })
  );
} catch (error) {
  console.error(
    JSON.stringify({
      validated: false,
      reason:
        error instanceof MindbodyError
          ? error.reason
          : "configuration_or_mapping_review_required",
      ...(error instanceof MindbodyError ? { status: error.status } : {})
    })
  );
  process.exitCode = 1;
}
