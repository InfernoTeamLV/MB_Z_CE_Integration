import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";

// This signs the EXACT bytes in samples/client-created.json.
const key = process.env.MINDBODY_WEBHOOK_SIGNATURE_KEY;
if (!key) {
  console.error("Set MINDBODY_WEBHOOK_SIGNATURE_KEY in your local .env file.");
  process.exit(1);
}
const filePath = process.argv[2] ?? "samples/client-created.json";
const rawBody = readFileSync(filePath);
const signature = createHmac("sha256", Buffer.from(key, "utf8"))
  .update(rawBody)
  .digest("base64");
console.log(`X-Mindbody-Signature: sha256=${signature}`);
console.log(
  "Important: paste the sample into Insomnia Body > Raw without reformatting it."
);
console.log("If you modify even one space/newline, regenerate the signature.");
