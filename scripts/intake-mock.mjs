import { readFileSync } from "node:fs";

export const syntheticIntake = JSON.parse(
  readFileSync(new URL("../samples/coachengine-intake.json", import.meta.url), "utf8")
);

export const syntheticIntakeEnv = {
  MINDBODY_SITE_ID: "12345",
  MINDBODY_API_KEY: "synthetic-api-key",
  MINDBODY_STAFF_USERNAME: "synthetic-staff",
  MINDBODY_STAFF_PASSWORD: "synthetic-password",
  COACHENGINE_INTAKE_SECRET: "local-synthetic-intake-secret-0001",
  COACHENGINE_LOCATION_ID: "synthetic-location",
  COACHENGINE_INTAKE_FORM_ID: "synthetic-intake-form",
  MINDBODY_CLIENT_CREATION_ENABLED: "true"
};

export const jsonResponse = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" }
  });

// A deterministic fake API. This function never delegates to network fetch.
export function createSyntheticMindbody({ clients = [], intercept } = {}) {
  const state = {
    clients: structuredClone(clients),
    calls: [],
    creations: 0
  };
  const required = [
    "AddressLine1",
    "City",
    "State",
    "PostalCode",
    "HomePhone",
    "MobilePhone",
    "BirthDate"
  ];
  return {
    state,
    async fetch(url, options) {
      const parsed = new URL(url);
      if (parsed.origin !== "https://api.mindbodyonline.com")
        throw new Error("Unexpected synthetic API origin");
      const body = options.body ? JSON.parse(options.body) : undefined;
      state.calls.push({
        path: parsed.pathname,
        query: parsed.searchParams,
        options,
        body
      });
      const replacement = await intercept?.(parsed, options, body, state);
      if (replacement) return replacement;
      if (parsed.pathname === "/public/v6/usertoken/issue") {
        return jsonResponse({
          TokenType: "Bearer",
          AccessToken: "synthetic-staff-token",
          Expires: "2099-01-01T00:00:00Z"
        });
      }
      if (parsed.pathname === "/public/v6/client/requiredclientfields")
        return jsonResponse({ RequiredClientFields: required });
      if (parsed.pathname === "/public/v6/client/clients") {
        const email = parsed.searchParams.get("request.searchText").toLowerCase();
        const matches = state.clients.filter(
          (client) =>
            typeof client.Email !== "string" ||
            client.Email.toLowerCase().includes(email)
        );
        const offset = Number(parsed.searchParams.get("request.offset"));
        return jsonResponse({
          PaginationResponse: { TotalResults: matches.length },
          Clients: matches.slice(offset, offset + 100)
        });
      }
      if (parsed.pathname === "/public/v6/client/addclient") {
        if (body.Test)
          return jsonResponse({ Client: { Id: "VALIDATED", UniqueId: 0 } });
        state.creations++;
        const client = {
          ...body,
          Id: "SYNTHETIC-" + state.creations,
          UniqueId: 1000 + state.creations,
          Active: true
        };
        state.clients.push(client);
        return jsonResponse({ Client: client });
      }
      throw new Error("Unexpected synthetic API route");
    }
  };
}
