import { handleCoachEngineIntake } from "../../src/intake/receiver.mjs";
import { intakeEnvironment, intakeOutbox } from "../../src/intake/runtime.mjs";

export default async function handler(request, context) {
  return handleCoachEngineIntake(request, {
    env: intakeEnvironment(context),
    getOutbox: intakeOutbox
  });
}
