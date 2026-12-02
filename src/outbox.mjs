export function createOutbox(db) {
  return {
    async enqueue({ eventKey, payloadHash, site, payload }) {
      const { rows } = await db.query(
        `INSERT INTO relay_events (event_key, payload_hash, site_id, payload)
         VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT (event_key) DO NOTHING
         RETURNING event_key`,
        [eventKey, payloadHash, site, JSON.stringify(payload)]
      );
      if (rows.length) return "queued";
      const existing = await db.query(
        "SELECT payload_hash FROM relay_events WHERE event_key = $1",
        [eventKey]
      );
      return existing.rows[0]?.payload_hash === payloadHash ? "duplicate" : "conflict";
    },
    async maintain() {
      // A process that died while sending may have already reached Zapier.
      await db.query(`UPDATE relay_events SET status = 'needs_review', updated_at = now()
        WHERE status = 'sending' AND updated_at < now() - interval '2 minutes'`);
      // Keep opaque event keys for deduplication, and minimize contact retention.
      await db.query(`UPDATE relay_events SET payload = NULL, status = 'expired', updated_at = now()
        WHERE payload IS NOT NULL AND created_at < now() - interval '7 days'`);
    },
    async claim(site) {
      const { rows } = await db.query(
        `UPDATE relay_events SET status = 'sending', attempts = attempts + 1, updated_at = now()
         WHERE event_key = (
           SELECT event_key FROM relay_events
           WHERE status = 'pending' AND next_attempt_at <= now() AND site_id = $1
           ORDER BY next_attempt_at, event_key LIMIT 1 FOR UPDATE SKIP LOCKED
         ) RETURNING event_key, payload, attempts`,
        [site]
      );
      return rows[0] ?? null;
    },
    async delivered(eventKey) {
      const result = await db.query(
        `UPDATE relay_events SET status = 'delivered', payload = NULL, updated_at = now()
         WHERE event_key = $1 AND status = 'sending' RETURNING event_key`,
        [eventKey]
      );
      if (!result.rows.length) throw new Error("Delivery state changed");
    },
    async rejected(eventKey, attempts) {
      const delaySeconds = Math.min(60 * 2 ** (attempts - 1), 900);
      await db.query(
        `UPDATE relay_events SET status = $2, next_attempt_at = now() + ($3 * interval '1 second'), updated_at = now()
         WHERE event_key = $1 AND status = 'sending'`,
        [eventKey, attempts >= 8 ? "needs_review" : "pending", delaySeconds]
      );
    },
    async uncertain(eventKey) {
      await db.query(
        `UPDATE relay_events SET status = 'needs_review', updated_at = now()
         WHERE event_key = $1 AND status = 'sending'`,
        [eventKey]
      );
    }
  };
}
