import { siteId, validZapierUrl } from "./relay.mjs";

export async function dispatch({
  env = {},
  getOutbox,
  fetchImpl = fetch,
  logger = console,
  now = Date.now
} = {}) {
  if (env.WEBHOOK_FORWARDING_ENABLED !== "true") return { enabled: false };
  const site = siteId(env.MINDBODY_SITE_ID);
  if (site === null || !validZapierUrl(env.ZAPIER_CATCH_HOOK_URL)) {
    logger.error("relay_dispatch_configuration_invalid");
    throw new Error("Dispatcher not configured");
  }
  // Three 4-second HTTP attempts plus bounded DB queries fit a scheduled run.
  const deadline = now() + 20_000;
  let delivered = 0;
  try {
    const store = getOutbox();
    await store.maintain();
    for (let index = 0; index < 3 && now() < deadline; index++) {
      const item = await store.claim(site);
      if (!item) break;
      let response;
      try {
        response = await fetchImpl(env.ZAPIER_CATCH_HOOK_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": item.event_key
          },
          body: JSON.stringify(item.payload),
          redirect: "manual",
          signal: AbortSignal.timeout(4000)
        });
      } catch {
        await store.uncertain(item.event_key);
        logger.error("relay_delivery_uncertain");
        continue;
      }
      // Never read or log a response body; it may echo contacts or secrets.
      await response.body?.cancel();
      if (response.ok) {
        await store.delivered(item.event_key);
        delivered++;
        logger.info("relay_event_delivered");
      } else {
        await store.rejected(item.event_key, item.attempts);
        logger.warn("relay_delivery_rejected", { status: response.status });
      }
    }
    return { enabled: true, delivered };
  } catch {
    logger.error("relay_dispatch_storage_failure");
    throw new Error("Dispatcher storage unavailable");
  }
}
