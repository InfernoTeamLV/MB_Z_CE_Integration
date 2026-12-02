import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const MAX_BODY_BYTES = 256 * 1024;
export const RESPONSE_HEADERS = {
  "Cache-Control": "no-store",
  "Content-Type": "text/plain; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'"
};

export function respond(status, message = "") {
  return new Response(message || null, {
    status,
    headers: {
      ...RESPONSE_HEADERS,
      ...(status === 405 ? { Allow: "GET, HEAD, POST" } : {}),
      ...(status === 503 ? { "Retry-After": "900" } : {})
    }
  });
}

export function siteId(value) {
  if (typeof value !== "string" || !/^-?\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number !== 0 ? number : null;
}

export function validZapierUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname === "hooks.zapier.com" &&
      url.port === "" &&
      /^\/hooks\/catch\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/$/.test(url.pathname) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

function signatureIsValid(body, supplied, key) {
  const expected = `sha256=${createHmac("sha256", key).update(body).digest("base64")}`;
  if (typeof supplied !== "string" || !/^sha256=[A-Za-z0-9+/]{43}=$/.test(supplied))
    return false;
  return timingSafeEqual(Buffer.from(supplied, "utf8"), Buffer.from(expected, "utf8"));
}

async function readBody(request) {
  const declared = request.headers.get("content-length");
  if (
    declared !== null &&
    (!/^\d+$/.test(declared) || Number(declared) > MAX_BODY_BYTES)
  )
    return null;
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, size);
  } finally {
    reader.releaseLock();
  }
}

const object = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value, max) =>
  typeof value === "string" &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(value);

function contactPayload(event) {
  const d = event.eventData;
  if (
    event.eventSchemaVersion !== 1 ||
    !text(event.messageId, 200) ||
    !event.messageId.trim() ||
    !text(d.clientId, 100) ||
    !d.clientId.trim()
  )
    return null;
  for (const name of ["firstName", "lastName"]) {
    if (d[name] != null && !text(d[name], 200)) return null;
  }
  for (const [name, max] of [
    ["email", 254],
    ["mobilePhone", 40]
  ]) {
    if (d[name] != null && !text(d[name], max)) return null;
  }
  const email = d.email?.trim() || null;
  const mobilePhone = d.mobilePhone?.trim() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  if (
    mobilePhone &&
    (!/^\+?[0-9 ()\-.]+$/.test(mobilePhone) ||
      !/^\d{7,15}$/.test(mobilePhone.replace(/\D/g, "")))
  )
    return null;
  return {
    messageId: event.messageId,
    eventId: "client.created",
    eventSchemaVersion: 1,
    eventData: {
      siteId: d.siteId,
      clientId: d.clientId,
      firstName: d.firstName?.trim() ?? "",
      lastName: d.lastName?.trim() ?? "",
      email,
      mobilePhone
    },
    source: "Mindbody"
  };
}

export async function handleMindbodyWebhook(
  request,
  { env = {}, getOutbox, logger = console } = {}
) {
  // Netlify may deliver HEAD verification as GET. Both are empty health checks.
  // Return before authentication, body parsing, storage access or forwarding.
  if (request.method === "HEAD" || request.method === "GET") return respond(200);
  if (request.method !== "POST") return respond(405, "Method not allowed");
  const configuredSite = siteId(env.MINDBODY_SITE_ID);
  const key = env.MINDBODY_WEBHOOK_SIGNATURE_KEY;
  if (configuredSite === null || typeof key !== "string" || !key.trim()) {
    logger.error("relay_configuration_missing");
    return respond(503, "Webhook receiver not configured");
  }
  let raw;
  try {
    raw = await readBody(request);
  } catch {
    return respond(400, "Unable to read request body");
  }
  if (raw === null) return respond(413, "Payload too large");
  if (!signatureIsValid(raw, request.headers.get("x-mindbody-signature"), key)) {
    logger.warn("relay_signature_rejected");
    return respond(401, "Invalid signature");
  }
  let event;
  try {
    event = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return respond(400, "Invalid JSON");
  }
  if (!object(event) || typeof event.eventId !== "string" || !object(event.eventData))
    return respond(422, "Invalid event");
  if (event.eventId !== "client.created") return respond(204);
  if (!Number.isSafeInteger(event.eventData.siteId))
    return respond(422, "Invalid site ID");
  if (event.eventData.siteId !== configuredSite) return respond(204);
  const payload = contactPayload(event);
  if (!payload) return respond(422, "Invalid client.created event");
  if (!payload.eventData.email && !payload.eventData.mobilePhone) return respond(204);
  if (env.WEBHOOK_FORWARDING_ENABLED !== "true")
    return respond(503, "Forwarding disabled");
  if (!validZapierUrl(env.ZAPIER_CATCH_HOOK_URL))
    return respond(503, "Zapier destination not configured");
  const eventKey = createHash("sha256")
    .update(`${configuredSite}:${event.messageId}`)
    .digest("hex");
  const payloadHash = createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");
  try {
    const result = await getOutbox().enqueue({
      eventKey,
      payloadHash,
      site: configuredSite,
      payload
    });
    if (result === "conflict")
      return respond(409, "Event ID reused with different data");
    logger.info(
      result === "duplicate" ? "relay_event_duplicate" : "relay_event_queued"
    );
    return respond(202, "Accepted");
  } catch {
    logger.error("relay_queue_unavailable");
    return respond(503, "Event storage unavailable");
  }
}
