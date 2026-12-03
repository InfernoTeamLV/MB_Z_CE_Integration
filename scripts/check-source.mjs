import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

if (process.versions.node.split(".")[0] !== "24") {
  throw new Error("Use the project-supported Node 24 runtime.");
}
async function checkDirectory(root) {
  for (const file of await readdir(root, { withFileTypes: true })) {
    const path = join(root, file.name);
    if (file.isDirectory()) await checkDirectory(path);
    else if (file.isFile() && /\.(?:mjs|cjs)$/.test(file.name))
      execFileSync(process.execPath, ["--check", path]);
  }
}
for (const root of ["src", "scripts", "tests", "netlify/functions", "zapier"])
  await checkDirectory(root);
const config = await readFile("netlify.toml", "utf8");
if (
  !config.includes('functions = "netlify/functions"') ||
  !config.includes('publish = "public"')
)
  throw new Error("Unexpected deploy paths");
if (
  /(?:WEBHOOK_FORWARDING_ENABLED|MINDBODY_CLIENT_CREATION_ENABLED)\s*=\s*["']?true/i.test(
    config
  )
)
  throw new Error("Unsafe integration default");
const example = await readFile(".env.example", "utf8");
for (const flag of ["WEBHOOK_FORWARDING_ENABLED", "MINDBODY_CLIENT_CREATION_ENABLED"]) {
  if (!example.includes(flag + "=false")) throw new Error("Unsafe environment example");
}
console.log("Source syntax and disabled integration defaults verified.");
