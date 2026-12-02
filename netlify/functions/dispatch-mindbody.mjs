import { dispatch } from "../../src/dispatcher.mjs";
import { environment, outbox } from "../../src/runtime.mjs";

export default async function handler(_request, context) {
  const result = await dispatch({ env: environment(context), getOutbox: outbox });
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}

// Once per minute in UTC; every minute has the same meaning across DST changes.
// Netlify schedules run on published production deploys only.
export const config = { schedule: "* * * * *" };
