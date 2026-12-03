import { clientBody, hash, mindbodyConfigured } from "./policy.mjs";

const BASE = "https://api.mindbodyonline.com";
const MAX_RESPONSE_BYTES = 1024 * 1024;
const sharedAuth = { current: undefined };

export class MindbodyError extends Error {
  constructor(reason, { status = 0, retryable = false, providerCode = "" } = {}) {
    super("Mindbody request failed");
    this.name = "MindbodyError";
    this.reason = reason;
    this.status = status;
    this.retryable = retryable;
    this.providerCode = providerCode;
  }
}

async function jsonBody(response) {
  if (!response.body) throw new Error("Missing API response");
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("API response exceeds limit");
      }
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, size))
    );
  } finally {
    reader.releaseLock();
  }
}

function reference(client) {
  const id =
    typeof client?.Id === "string"
      ? client.Id
      : Number.isSafeInteger(client?.Id)
        ? String(client.Id)
        : "";
  if (
    !id.trim() ||
    id.length > 100 ||
    /[\u0000-\u001f\u007f]/.test(id) ||
    !Number.isSafeInteger(client?.UniqueId) ||
    client.UniqueId <= 0
  )
    throw new MindbodyError("invalid_client_reference");
  return { id, uniqueId: client.UniqueId };
}

const normalizedName = (value) =>
  typeof value === "string"
    ? value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()
    : "";

export function createMindbodyApi(
  env,
  {
    fetchImpl = fetch,
    now = Date.now,
    deadline = Infinity,
    authCache = sharedAuth
  } = {}
) {
  if (!mindbodyConfigured(env)) throw new MindbodyError("configuration_invalid");
  const authKey = hash(
    JSON.stringify([
      env.MINDBODY_SITE_ID,
      env.MINDBODY_API_KEY,
      env.MINDBODY_STAFF_USERNAME,
      env.MINDBODY_STAFF_PASSWORD
    ])
  );

  async function send(path, { method = "GET", body, token, writing = false } = {}) {
    const remaining = deadline - now();
    if (remaining < 500)
      throw new MindbodyError("read_time_budget", { retryable: !writing });
    let response;
    try {
      response = await fetchImpl(new URL(path, BASE).href, {
        method,
        headers: {
          "API-Key": env.MINDBODY_API_KEY,
          siteId: env.MINDBODY_SITE_ID,
          Accept: "application/json",
          "User-Agent": "IHP-Intake-Relay/1.0",
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(token ? { Authorization: "Bearer " + token } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: "manual",
        signal: AbortSignal.timeout(Math.max(1, Math.min(3000, Math.floor(remaining))))
      });
    } catch {
      throw new MindbodyError(
        writing ? "create_result_uncertain" : "read_transport_failed",
        { retryable: !writing }
      );
    }
    if (response.status === 401) authCache.current = undefined;
    let data;
    try {
      data = await jsonBody(response);
    } catch {
      throw new MindbodyError(
        writing ? "create_result_uncertain" : "invalid_api_response",
        {
          status: response.status,
          retryable: !writing && (response.status === 429 || response.status >= 500)
        }
      );
    }
    const providerCode =
      data?.Error?.Code === "InvalidClientCreation" ? "InvalidClientCreation" : "";
    if (!response.ok || data?.Error) {
      if (response.status === 401) authCache.current = undefined;
      throw new MindbodyError(writing ? "create_rejected" : "api_rejected", {
        status: response.status,
        retryable: !writing && (response.status === 429 || response.status >= 500),
        providerCode
      });
    }
    return data;
  }

  async function staffToken() {
    if (
      authCache.current?.key === authKey &&
      authCache.current.expires > now() + 60_000
    )
      return authCache.current.token;
    const data = await send("/public/v6/usertoken/issue", {
      method: "POST",
      body: {
        Username: env.MINDBODY_STAFF_USERNAME,
        Password: env.MINDBODY_STAFF_PASSWORD
      }
    });
    const expires = Date.parse(data?.Expires);
    if (
      typeof data?.TokenType !== "string" ||
      data.TokenType.toLowerCase() !== "bearer" ||
      typeof data?.AccessToken !== "string" ||
      !data.AccessToken ||
      /[\r\n]/.test(data.AccessToken) ||
      !Number.isFinite(expires) ||
      expires <= now() + 10_000
    )
      throw new MindbodyError("invalid_staff_auth_response");
    authCache.current = { key: authKey, token: data.AccessToken, expires };
    return data.AccessToken;
  }

  return {
    async findExisting(payload) {
      const token = await staffToken();
      const matches = [];
      let offset = 0;
      for (let page = 0; page < 3; page++) {
        const url = new URL("/public/v6/client/clients", BASE);
        url.searchParams.set("request.searchText", payload.contact.email);
        url.searchParams.set("request.includeInactive", "true");
        url.searchParams.set("request.limit", "100");
        url.searchParams.set("request.offset", String(offset));
        const data = await send(url.pathname + url.search, { token });
        const total = data?.PaginationResponse?.TotalResults;
        if (
          !Array.isArray(data?.Clients) ||
          data.Clients.length > 100 ||
          !Number.isSafeInteger(total) ||
          total < offset + data.Clients.length ||
          (data.Clients.length === 0 && total > offset)
        )
          throw new MindbodyError("invalid_search_response");
        for (const client of data.Clients) {
          if (typeof client?.Email !== "string")
            return { kind: "review", reason: "lookup_identity_unverifiable" };
          if (client.Email.trim().toLowerCase() === payload.contact.email)
            matches.push(client);
        }
        offset += data.Clients.length;
        if (offset >= total) {
          if (matches.length === 0) return { kind: "none" };
          if (matches.length !== 1)
            return { kind: "review", reason: "ambiguous_existing_client" };
          const client = matches[0];
          if (
            normalizedName(client.FirstName) !==
              normalizedName(payload.contact.firstName) ||
            normalizedName(client.LastName) !== normalizedName(payload.contact.lastName)
          )
            return { kind: "review", reason: "existing_client_name_mismatch" };
          if (
            typeof client.BirthDate === "string" &&
            /^\d{4}-\d{2}-\d{2}/.test(client.BirthDate) &&
            client.BirthDate.slice(0, 10) !== payload.contact.birthDate
          )
            return { kind: "review", reason: "existing_client_birthdate_mismatch" };
          if (
            client.Inactive === true ||
            client.Active === false ||
            client.IsCompany === true
          )
            return { kind: "review", reason: "existing_client_requires_review" };
          return { kind: "match", client: reference(client) };
        }
      }
      return { kind: "review", reason: "search_limit_reached" };
    },

    async requiredFields() {
      const data = await send("/public/v6/client/requiredclientfields", {
        token: await staffToken()
      });
      if (
        !Array.isArray(data?.RequiredClientFields) ||
        data.RequiredClientFields.length > 100 ||
        !data.RequiredClientFields.every((field) => typeof field === "string")
      )
        throw new MindbodyError("invalid_required_fields_response");
      return data.RequiredClientFields;
    },

    async create(payload, { test = false } = {}) {
      if (typeof test !== "boolean") throw new MindbodyError("invalid_test_flag");
      const token = await staffToken();
      const data = await send("/public/v6/client/addclient", {
        method: "POST",
        token,
        body: clientBody(payload, test),
        writing: !test
      });
      return test ? { validated: true } : reference(data?.Client);
    }
  };
}
