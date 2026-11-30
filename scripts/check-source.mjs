import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

if (process.versions.node.split(".")[0] !== "24") {
  throw new Error("Use the project-supported Node 24 runtime.");
}

for (const root of ["src", "scripts", "tests", "netlify/functions"]) {
  for (const file of await readdir(root)) {
    if (file.endsWith(".mjs"))
      execFileSync(process.execPath, ["--check", join(root, file)]);
  }
}
const config = await readFile("netlify.toml", "utf8");
if (
  !config.includes('functions = "netlify/functions"') ||
  !config.includes('publish = "public"')
)
  throw new Error("Unexpected deploy paths");
if (/WEBHOOK_FORWARDING_ENABLED\s*=\s*true/i.test(config))
  throw new Error("Unsafe forwarding default");
const example = await readFile(".env.example", "utf8");
if (!example.includes("WEBHOOK_FORWARDING_ENABLED=false"))
  throw new Error("Unsafe environment example");
console.log("Source syntax and deployment defaults verified.");
