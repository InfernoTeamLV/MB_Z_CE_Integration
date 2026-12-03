import {
  receiverConfigured,
  mindbodyConfigured,
  validateIntake,
  intakeKeys,
  supportedRequirements
} from "./policy.mjs";
import { createMindbodyApi, MindbodyError } from "./mindbody.mjs";

export async function dispatchIntake({
  env = {},
  getOutbox,
  fetchImpl = fetch,
  logger = console,
  now = Date.now,
  getApi
} = {}) {
  if (env.MINDBODY_CLIENT_CREATION_ENABLED !== "true") return { enabled: false };
  if (!receiverConfigured(env) || !mindbodyConfigured(env)) {
    logger.error("intake_dispatch_configuration_invalid");
    throw new Error("Intake dispatcher not configured");
  }
  const deadline = now() + 20_000;
  let store, item;
  let creating = false;
  try {
    store = getOutbox();
    await store.maintain();
    item = await store.claim(Number(env.MINDBODY_SITE_ID));
    if (!item) return { enabled: true, outcome: "idle" };
    const parsed = validateIntake(item.payload, env, new Date(now()));
    if (
      parsed.error ||
      intakeKeys(parsed.payload, env.MINDBODY_SITE_ID).intakeKey !== item.intake_key
    ) {
      await store.review(item, "source_configuration_changed");
      logger.warn("intake_review_required");
      return { enabled: true, outcome: "needs_review" };
    }
    const payload = parsed.payload;
    const api = getApi
      ? getApi()
      : createMindbodyApi(env, { fetchImpl, now, deadline });
    const existing = await api.findExisting(payload);
    if (existing.kind === "review") {
      await store.review(item, existing.reason);
      logger.warn("intake_review_required");
      return { enabled: true, outcome: "needs_review" };
    }
    if (existing.kind === "match") {
      await store.complete(item, "matched", existing.client);
      logger.info("intake_existing_profile_matched");
      return { enabled: true, outcome: "matched" };
    }
    const fields = await api.requiredFields();
    if (!supportedRequirements(fields, payload)) {
      await store.review(item, "required_fields_not_supported");
      logger.warn("intake_review_required");
      return { enabled: true, outcome: "needs_review" };
    }
    if (deadline - now() < 6000) {
      await store.retryRead(item, "read_time_budget");
      return { enabled: true, outcome: "retry" };
    }
    // Commit this state BEFORE the external write. A lost response cannot
    // silently turn a later invocation into another AddClient request.
    await store.markCreating(item);
    creating = true;
    let client;
    try {
      client = await api.create(payload);
    } catch (error) {
      if (
        error instanceof MindbodyError &&
        error.providerCode === "InvalidClientCreation"
      ) {
        // A different source may have created the same profile after our lookup.
        // Reconcile with a READ; never retry the creation POST automatically.
        const reconciled = await api.findExisting(payload);
        if (reconciled.kind === "match") {
          await store.complete(item, "matched", reconciled.client);
          logger.info("intake_existing_profile_matched");
          return { enabled: true, outcome: "matched" };
        }
      }
      throw error;
    }
    await store.complete(item, "created", client);
    logger.info("intake_profile_created");
    return { enabled: true, outcome: "created" };
  } catch (error) {
    if (!item || !store) {
      logger.error("intake_dispatch_storage_failure");
      throw new Error("Intake storage unavailable");
    }
    const reason =
      error instanceof MindbodyError && /^[a-z0-9_]{1,64}$/.test(error.reason)
        ? error.reason
        : creating
          ? "create_result_uncertain"
          : "processor_failure";
    try {
      if (!creating && error instanceof MindbodyError && error.retryable) {
        await store.retryRead(item, reason);
        const exhausted = item.attempts >= 8;
        logger.warn(
          exhausted ? "intake_review_required" : "intake_read_retry_scheduled"
        );
        return { enabled: true, outcome: exhausted ? "needs_review" : "retry" };
      }
      await store.review(item, reason);
      logger.warn("intake_review_required");
      return { enabled: true, outcome: "needs_review" };
    } catch {
      // A committed completion is already safe; an uncommitted write lease
      // becomes needs_review on maintenance. Neither state is blindly replayed.
      logger.error("intake_dispatch_storage_failure");
      throw new Error("Intake storage unavailable");
    }
  }
}
