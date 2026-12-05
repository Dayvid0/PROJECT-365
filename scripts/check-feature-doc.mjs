#!/usr/bin/env node
import { execSync } from "node:child_process";

const args = new Set(process.argv.slice(2));
const strict = args.has("--strict");
const base = [...args].find((arg) => arg.startsWith("--base="))?.slice("--base=".length);

function git(cmd) {
  return execSync(`git ${cmd}`, { encoding: "utf8" }).trim();
}

function names(cmd) {
  const out = git(cmd);
  return out ? out.split("\n").filter(Boolean) : [];
}

const changed = new Set([
  ...names("diff --name-only"),
  ...names("diff --name-only --cached"),
  ...names("ls-files --others --exclude-standard"),
  ...(base ? names(`diff --name-only ${base}...HEAD`) : []),
]);

if (changed.size === 0) {
  console.log("feature:check: no local changes detected.");
  process.exit(0);
}

const featureTouched = changed.has("feature.md");
const relevant = [...changed].filter((file) =>
  /^(src\/app\/|src\/components\/|src\/server\/|src\/domain\/|src\/lib\/|drizzle\/|public\/sw\.js)/.test(file)
);
const testsOnly = relevant.length > 0 && relevant.every((file) => /(__tests__|\.test\.|\.spec\.)/.test(file));

if (relevant.length === 0) {
  console.log("feature:check: no feature-surface files changed.");
  process.exit(0);
}

if (featureTouched) {
  console.log("feature:check: feature.md updated.");
  process.exit(0);
}

if (testsOnly) {
  console.log("feature:check: test-only changes detected; feature.md update not required.");
  process.exit(0);
}

const message = [
  "feature:check: feature-surface files changed but feature.md was not updated.",
  "Changed feature-surface files:",
  ...relevant.slice(0, 20).map((file) => `- ${file}`),
  relevant.length > 20 ? `- ...and ${relevant.length - 20} more` : null,
  "Update feature.md (or run with --strict only in CI once adopted).",
].filter(Boolean).join("\n");

if (strict) {
  console.error(message);
  process.exit(1);
}

console.warn(message);
process.exit(0);
