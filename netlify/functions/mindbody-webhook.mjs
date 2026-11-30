import { handleMindbodyWebhook } from "../../src/relay.mjs";
import { environment, outbox } from "../../src/runtime.mjs";

export default async function handler(request, context) {
  return handleMindbodyWebhook(request, {
    env: environment(context),
    getOutbox: outbox
  });
}
