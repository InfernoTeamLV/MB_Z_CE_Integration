import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createIntakeOutbox } from "../src/intake/outbox.mjs";
export {
  syntheticIntake as intakeFixture,
  syntheticIntakeEnv as intakeEnv,
  createSyntheticMindbody,
  jsonResponse
} from "../scripts/intake-mock.mjs";

export const quietIntakeLogger = { info() {}, warn() {}, error() {} };

export async function intakeDatabase() {
  const db = new PGlite();
  for (const file of [
    "20261130000100_create_relay_outbox.sql",
    "20261202000100_create_intake_jobs.sql"
  ]) {
    await db.exec(
      await readFile(
        new URL("../netlify/database/migrations/" + file, import.meta.url),
        "utf8"
      )
    );
  }
  return { db, store: createIntakeOutbox(db) };
}
