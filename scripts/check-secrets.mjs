import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";

const files = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  { encoding: "utf8" }
)
  .split("\0")
  .filter(Boolean);
const patterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,})\b/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /postgres(?:ql)?:\/\/[^\s:]+:[^\s@]+@/,
  /https:\/\/hooks\.zapier\.com\/hooks\/catch\/(?!111\/222\/)[0-9]{3,}\/[A-Za-z0-9_-]{5,}/
];
for (const file of files) {
  if (/(?:^|\/)\.env(?:\.|$)/.test(file) && file !== ".env.example")
    throw new Error(`Environment file staged: ${file}`);
  if (/(?:^|\/)(?:\.netlify|node_modules|\.local)\//.test(file))
    throw new Error(`Private build artifact staged: ${file}`);
  const content = await readFile(file, "utf8");
  if (patterns.some((pattern) => pattern.test(content)))
    throw new Error(`Possible secret in ${file}; value withheld`);
}
console.log("Source secret-pattern scan passed (not an exhaustive secret detector).");
