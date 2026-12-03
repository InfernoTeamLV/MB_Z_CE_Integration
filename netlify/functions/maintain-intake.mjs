import { intakeOutbox } from "../../src/intake/runtime.mjs";

export default async function handler() {
  try {
    // Purge retained contact payloads and resolve abandoned leases even while off.
    await intakeOutbox().maintain();
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" }
    });
  } catch {
    console.error("intake_maintenance_failed");
    throw new Error("Intake maintenance unavailable");
  }
}

// 10:00 UTC = 02:00 Pacific standard / 03:00 Pacific daylight time.
export const config = { schedule: "0 10 * * *" };
