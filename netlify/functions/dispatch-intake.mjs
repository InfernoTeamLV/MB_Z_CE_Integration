import { dispatchIntake } from "../../src/intake/dispatcher.mjs";
import { intakeEnvironment, intakeOutbox } from "../../src/intake/runtime.mjs";

export default async function handler(_request, context) {
  const result = await dispatchIntake({
    env: intakeEnvironment(context),
    getOutbox: intakeOutbox
  });
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}

// One job per minute; UTC minute boundaries do not change across DST.
// Netlify schedules fire on published production deploys only.
export const config = { schedule: "* * * * *" };
