import { createHmac, timingSafeEqual } from "node:crypto";

// Mindbody documentation: https://developers.mindbodyonline.com/WebhooksDocumentation
// Designed for Netlify's modern (Request => Response) Functions runtime.
const MAX_BODY_BYTES = 256 * 1024;
const REQUEST_TIMEOUT_MS = 6_500; // Mindbody expects a 2xx within 10 seconds.

function respond(status, message = "") {
  return new Response(message || null, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

function signatureIsValid(bodyBuffer, header, signingKey) {
  if (typeof header !== "string" || !header.startsWith("sha256=")) {
    return false;
  }
  const encoded = header.slice("sha256=".length);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return false;

  const supplied = Buffer.from(encoded, "base64");
  const expected = createHmac("sha256", Buffer.from(signingKey, "utf8"))
    .update(bodyBuffer)
    .digest();

  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function validZapierUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "https:" &&
      url.hostname === "hooks.zapier.com" &&
      url.pathname.startsWith("/hooks/catch/") &&
      url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

/**
 * Exported separately for dependency-injected unit tests.
 * No API keys, contact details, request bodies or webhook URLs are logged.
 */
export async function handleMindbodyWebhook(
  request,
  { env = process.env, fetchImpl = fetch, logger = console } = {}
) {
  if (request.method === "HEAD") return respond(200);
  if (request.method !== "POST") return respond(405, "Method not allowed");

  const signingKey = env.MINDBODY_WEBHOOK_SIGNATURE_KEY;
  const configuredSite = env.MINDBODY_SITE_ID;
  if (!signingKey || !configuredSite) {
    logger.error("relay_missing_signing_key_or_site_id");
    return respond(503, "Webhook receiver not configured");
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) return respond(413, "Payload too large");

  let rawBody;
  try {
    rawBody = Buffer.from(await request.arrayBuffer());
  } catch {
    return respond(400, "Unable to read request body");
  }
  if (rawBody.length > MAX_BODY_BYTES) return respond(413, "Payload too large");

  if (!signatureIsValid(
    rawBody,
    request.headers.get("x-mindbody-signature"),
    signingKey
  )) {
    logger.warn("relay_signature_rejected");
    return respond(401, "Invalid signature");
  }

  let event;
  try {
    event = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return respond(400, "Invalid JSON");
  }

  // Accept only the specific event and activated studio we're integrating.
  if (
    event?.eventId !== "client.created" ||
    String(event?.eventData?.siteId) !== String(configuredSite)
  ) {
    return respond(204);
  }

  if (
    event.eventSchemaVersion !== 1 ||
    !event.messageId ||
    !event.eventData.clientId
  ) {
    logger.warn("relay_invalid_client_created_event");
    return respond(422, "Invalid client.created event");
  }

  const d = event.eventData;
  const email = typeof d.email === "string" ? d.email.trim() : "";
  const mobilePhone = typeof d.mobilePhone === "string" ? d.mobilePhone.trim() : "";

  // Avoid creating unidentifiable contacts in LeadConnector.
  if (!email && !mobilePhone) {
    logger.info("relay_skipped_no_contact_channel");
    return respond(204);
  }

  // Explicit launch switch: deploy safely before going live.
  if (env.FORWARD_TO_ZAPIER !== "true") {
    logger.info("relay_forwarding_disabled");
    return respond(503, "Forwarding disabled");
  }

  const zapierUrl = env.ZAPIER_CATCH_HOOK_URL;
  if (!validZapierUrl(zapierUrl)) {
    logger.error("relay_invalid_zapier_url");
    return respond(503, "Zapier destination not configured");
  }

  // Match the fields already mapped in the user's existing Zap.
  const forwardingPayload = {
    messageId: event.messageId,
    eventId: event.eventId,
    eventSchemaVersion: event.eventSchemaVersion,
    eventData: {
      siteId: d.siteId,
      clientId: String(d.clientId),
      firstName: d.firstName ?? "",
      lastName: d.lastName ?? "",
      email: email || null,
      mobilePhone: mobilePhone || null
    },
    source: "Mindbody"
  };

  try {
    const result = await fetchImpl(zapierUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(forwardingPayload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    if (!result.ok) {
      logger.error("relay_zapier_non_2xx", { status: result.status });
      return respond(502, "Downstream delivery failed");
    }
  } catch (error) {
    // Mindbody should retry rather than being falsely acknowledged.
    logger.error("relay_zapier_delivery_error", { kind: error?.name ?? "Error" });
    return respond(502, "Downstream delivery failed");
  }

  logger.info("relay_event_forwarded");
  return respond(204);
}

export default async function handler(request) {
  return handleMindbodyWebhook(request);
}
