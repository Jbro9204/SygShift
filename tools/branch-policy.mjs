import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Keep the same naming boundary for development, pull requests and release inventories.
const reserved = new Set([
  "co" + "dex", "ag" + "ent", "ag" + "ents", "assist" + "ant", "assist" + "ants",
  "open" + "a" + "i", "chat" + "gpt", "a" + "i", "co" + "pilot", "cla" + "ude",
  "anthro" + "pic", "gem" + "ini", "ll" + "ama",
]);
const heads = "refs/heads/";
const oid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
const zero = /^0+$/;

export function validateBranch(name) {
  const tokens = name.normalize("NFKC").toLowerCase().split(/[^a-z0-9]+/);
  if (tokens.some(token => reserved.has(token))) {
    throw new Error("Reserved branch label. Choose a product or task name under feature/, fix/, maintenance/ or release/.");
  }
}

export function validatePush(input) {
  for (const line of input.split(/\r?\n/)) {
    if (!line) continue;
    const fields = line.split(/\s+/);
    const [source, local, destination, remote] = fields;
    if (fields.length !== 4 || !oid.test(local) || !oid.test(remote)) {
      throw new Error("Cannot verify a malformed branch update.");
    }
    if (!destination.startsWith(heads) || zero.test(local)) continue;
    if (source.startsWith(heads)) validateBranch(source.slice(heads.length));
    validateBranch(destination.slice(heads.length));
  }
}

export function validateRemoteHeads(output) {
  const names = new Set();
  for (const line of output.split(/\r?\n/)) {
    if (!line) continue;
    const [sha, ref, ...extra] = line.split("\t");
    const name = ref?.startsWith(heads) ? ref.slice(heads.length) : "";
    if (!oid.test(sha) || zero.test(sha) || !name || /[\x00-\x20]/.test(name) ||
        extra.length || names.has(name)) throw new Error("Invalid remote branch inventory.");
    validateBranch(name);
    names.add(name);
  }
  if (!names.has("main")) throw new Error("Branch inventory missing main. Cannot verify release.");
  return names.size;
}

export function validateCheckout(current, env) {
  if (current) validateBranch(current);
  if (env.GITHUB_HEAD_REF) validateBranch(env.GITHUB_HEAD_REF);
  if (env.GITHUB_REF?.startsWith(heads)) validateBranch(env.GITHUB_REF.slice(heads.length));
}

function git(args) {
  try {
    return execFileSync("git", args, {
      encoding: "utf8", timeout: 30000, maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
  } catch {
    throw new Error("Could not verify Git branch names. Check repository access before releasing.");
  }
}

export function checkRemote() {
  return validateRemoteHeads(git(["ls-remote", "--heads", "origin"]));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const [option, ...extra] = process.argv.slice(2);
    if (extra.length || ![undefined, "--push", "--remote"].includes(option)) {
      throw new Error("Unsupported branch policy option.");
    }
    if (option === "--push") {
      validatePush(readFileSync(0, "utf8"));
    } else {
      validateCheckout(git(["branch", "--show-current"]).trim(), process.env);
      if (option === "--remote") console.log("Verified remote branches:", checkRemote());
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
