import { createHash, timingSafeEqual } from "node:crypto";
import {
  MAX_INTAKE_BYTES,
  reply,
  receiverConfigurationIssues,
  mindbodyConfigured,
  validateIntake,
  intakeKeys
} from "./policy.mjs";

function authorized(request, secret) {
  const match = /^Bearer ([\x21-\x7e]{32,256})$/i.exec(
    request.headers.get("authorization") ?? ""
  );
  if (!match) return false;
  const digest = (value) => createHash("sha256").update(value, "utf8").digest();
  return timingSafeEqual(digest(match[1]), digest(secret));
}

async function readBody(request) {
  const declared = request.headers.get("content-length");
  if (
    declared !== null &&
    (!/^\d+$/.test(declared) || Number(declared) > MAX_INTAKE_BYTES)
  )
    return null;
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_INTAKE_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, bytes);
  } finally {
    reader.releaseLock();
  }
}

export async function handleCoachEngineIntake(
  request,
  { env = {}, getOutbox, logger = console, now = () => new Date() } = {}
) {
  if (request.method === "HEAD" || request.method === "GET") return reply(200);
  if (request.method !== "POST") return reply(405, "Method not allowed");
  const configurationIssues = receiverConfigurationIssues(env);
  if (configurationIssues.length) {
    // Only allowlisted variable names; never log env values or request contents.
    logger.error(
      "intake_receiver_not_configured invalidFields=" + configurationIssues.join(",")
    );
    return reply(503, "Intake receiver not configured");
  }
  if (!authorized(request, env.COACHENGINE_INTAKE_SECRET)) {
    logger.warn("intake_authorization_rejected");
    return reply(401, "Unauthorized");
  }
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? ""))
    return reply(415, "Use application/json");
  let raw;
  try {
    raw = await readBody(request);
  } catch {
    return reply(400, "Unable to read request body");
  }
  if (raw === null) return reply(413, "Payload too large");
  let input;
  try {
    input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return reply(400, "Invalid JSON");
  }
  const result = validateIntake(input, env, now());
  if (result.error) return reply(422, result.error);
  if (env.MINDBODY_CLIENT_CREATION_ENABLED !== "true")
    return reply(503, "Mindbody client creation disabled");
  if (!mindbodyConfigured(env)) {
    logger.error("intake_mindbody_not_configured");
    return reply(503, "Mindbody access not configured");
  }
  try {
    const outcome = await getOutbox().enqueue({
      ...intakeKeys(result.payload, env.MINDBODY_SITE_ID),
      site: Number(env.MINDBODY_SITE_ID),
      payload: result.payload
    });
    if (outcome === "conflict")
      return reply(409, "Contact identity or data changed; review required");
    logger.info(outcome === "duplicate" ? "intake_duplicate" : "intake_queued");
    return reply(202, "Accepted");
  } catch {
    logger.error("intake_storage_unavailable");
    return reply(503, "Intake storage unavailable");
  }
}
