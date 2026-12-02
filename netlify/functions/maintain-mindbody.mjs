import { outbox } from "../../src/runtime.mjs";

export default async function handler() {
  try {
    // Retention and abandoned-send review continue while forwarding is paused.
    await outbox().maintain();
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" }
    });
  } catch {
    console.error("relay_maintenance_failed");
    throw new Error("Relay maintenance unavailable");
  }
}

// 10:00 UTC daily = 02:00 Pacific standard / 03:00 Pacific daylight time.
export const config = { schedule: "0 10 * * *" };
