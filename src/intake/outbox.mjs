import { randomUUID } from "node:crypto";

export function createIntakeOutbox(db) {
  async function changed(query, values) {
    const result = await db.query(query, values);
    if (result.rows.length !== 1) throw new Error("Intake lease changed");
  }

  return {
    async enqueue({ intakeKey, emailKey, payloadHash, site, payload }) {
      const result = await db.query(
        "INSERT INTO intake_jobs (intake_key, email_key, payload_hash, site_id, payload) " +
          "VALUES ($1, $2, $3, $4, $5::jsonb) ON CONFLICT DO NOTHING RETURNING intake_key",
        [intakeKey, emailKey, payloadHash, site, JSON.stringify(payload)]
      );
      if (result.rows.length) return "queued";
      const existing = await db.query(
        "SELECT intake_key, payload_hash FROM intake_jobs " +
          "WHERE intake_key = $1 OR email_key = $2",
        [intakeKey, emailKey]
      );
      return existing.rows.length === 1 &&
        existing.rows[0].intake_key === intakeKey &&
        existing.rows[0].payload_hash === payloadHash
        ? "duplicate"
        : "conflict";
    },

    async maintain() {
      await db.query(
        "UPDATE intake_jobs SET status = 'needs_review', reason_code = 'create_result_uncertain', " +
          "lease_token = NULL, lease_expires_at = NULL, updated_at = now() " +
          "WHERE status = 'creating' AND lease_expires_at <= now()"
      );
      await db.query(
        "UPDATE intake_jobs SET status = CASE WHEN attempts >= 8 THEN 'needs_review' ELSE 'pending' END, " +
          "reason_code = 'read_lease_expired', lease_token = NULL, lease_expires_at = NULL, " +
          "next_attempt_at = now() + interval '1 minute', updated_at = now() " +
          "WHERE status = 'checking' AND lease_expires_at <= now()"
      );
      await db.query(
        "UPDATE intake_jobs SET payload = NULL, status = 'expired', reason_code = 'payload_expired', " +
          "lease_token = NULL, lease_expires_at = NULL, updated_at = now() " +
          "WHERE payload IS NOT NULL AND created_at < now() - interval '7 days' " +
          "AND (status NOT IN ('checking', 'creating') OR lease_expires_at <= now())"
      );
    },

    async claim(site) {
      const lease = randomUUID();
      const { rows } = await db.query(
        "UPDATE intake_jobs SET status = 'checking', attempts = attempts + 1, " +
          "lease_token = $2, lease_expires_at = now() + interval '90 seconds', updated_at = now() " +
          "WHERE intake_key = (SELECT intake_key FROM intake_jobs " +
          "WHERE site_id = $1 AND status = 'pending' AND attempts < 8 AND next_attempt_at <= now() " +
          "ORDER BY next_attempt_at, intake_key LIMIT 1 FOR UPDATE SKIP LOCKED) " +
          "RETURNING intake_key, payload, attempts, lease_token",
        [site, lease]
      );
      return rows[0] ?? null;
    },

    async markCreating(item) {
      await changed(
        "UPDATE intake_jobs SET status = 'creating', updated_at = now() " +
          "WHERE intake_key = $1 AND lease_token = $2 AND status = 'checking' " +
          "AND lease_expires_at > now() RETURNING intake_key",
        [item.intake_key, item.lease_token]
      );
    },

    async complete(item, status, client) {
      if (!["created", "matched"].includes(status))
        throw new Error("Invalid intake completion");
      await changed(
        "UPDATE intake_jobs SET status = $3, payload = NULL, mindbody_client_id = $4, " +
          "mindbody_unique_id = $5, reason_code = NULL, lease_token = NULL, lease_expires_at = NULL, " +
          "completed_at = now(), updated_at = now() " +
          "WHERE intake_key = $1 AND lease_token = $2 AND status IN ('checking', 'creating') " +
          "AND lease_expires_at > now() RETURNING intake_key",
        [item.intake_key, item.lease_token, status, client.id, client.uniqueId]
      );
    },

    async review(item, reason) {
      if (!/^[a-z0-9_]{1,64}$/.test(reason)) throw new Error("Invalid intake reason");
      await changed(
        "UPDATE intake_jobs SET status = 'needs_review', reason_code = $3, " +
          "lease_token = NULL, lease_expires_at = NULL, updated_at = now() " +
          "WHERE intake_key = $1 AND lease_token = $2 AND status IN ('checking', 'creating') " +
          "RETURNING intake_key",
        [item.intake_key, item.lease_token, reason]
      );
    },

    async retryRead(item, reason) {
      if (!/^[a-z0-9_]{1,64}$/.test(reason)) throw new Error("Invalid intake reason");
      const seconds = Math.min(60 * 2 ** (item.attempts - 1), 900);
      await changed(
        "UPDATE intake_jobs SET status = CASE WHEN attempts >= 8 THEN 'needs_review' ELSE 'pending' END, " +
          "reason_code = $3, lease_token = NULL, lease_expires_at = NULL, " +
          "next_attempt_at = now() + ($4 * interval '1 second'), updated_at = now() " +
          "WHERE intake_key = $1 AND lease_token = $2 AND status = 'checking' RETURNING intake_key",
        [item.intake_key, item.lease_token, reason, seconds]
      );
    }
  };
}
