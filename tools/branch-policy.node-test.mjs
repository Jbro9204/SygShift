import assert from "node:assert/strict";
import test from "node:test";
import { validateBranch, validateCheckout, validatePush, validateRemoteHeads } from "./branch-policy.mjs";

const sha = "b".repeat(40);
const empty = "0".repeat(40);
const ordinary = "refs/heads/feature/staffing";
const blocked = ["co" + "dex", "ag" + "ent"];
const inventory = sha + "\trefs/heads/main\n";

test("neutral release, support, archived and dependency names stay usable", () => {
  for (const name of ["main", "production", "feature/clock", "fix/time", "maintenance/cleanup",
    "work/it-ticket", "release/accounts", "hotfix/latency", "dependabot/npm_and_yarn/pkg-5.1",
    "feature/management", "feature/email"]) validateBranch(name);
  assert.equal(validateRemoteHeads(inventory + sha + "\t" + ordinary + "\r\n"), 2);
});

test("case, path nesting and punctuation cannot hide reserved names", () => {
  for (const marker of [...blocked, "chat" + "gpt", "open" + "a" + "i", "assist" + "ant"]) {
    for (const label of [marker + "/x", "fix/" + marker.toUpperCase() + "-item", "item_" + marker]) {
      assert.throws(() => validateBranch(label), /branch/i);
    }
  }
});

test("all non-delete branch updates are checked, including alias pushes", () => {
  const valid = [ordinary, sha, ordinary, empty].join(" ") + "\n";
  validatePush(valid);
  for (const prefix of blocked) {
    const bad = "refs/heads/" + prefix + "/x";
    assert.throws(() => validatePush(valid + [bad, sha, ordinary, empty].join(" ")), /branch/i);
    assert.throws(() => validatePush(valid + ["HEAD", sha, bad, sha].join(" ")), /branch/i);
    validatePush(["(delete)", empty, bad, sha].join(" "));
  }
  validatePush(["refs/tags/v1", sha, "refs/tags/v1", empty].join(" "));
  assert.throws(() => validatePush("truncated"), /branch/i);
});

test("a missing, partial, duplicate or disallowed inventory fails closed", () => {
  for (const value of ["", "error", sha + "\t" + ordinary, inventory + inventory,
    inventory + empty + "\t" + ordinary, inventory + "wrong\t" + ordinary,
    inventory + sha + "\trefs/heads/" + blocked[1] + "/stale"]) {
    assert.throws(() => validateRemoteHeads(value), /branch/i);
  }
});

test("detached review and release candidates check the actual CI source ref", () => {
  validateCheckout("", { GITHUB_REF: "refs/pull/123/merge", GITHUB_HEAD_REF: "fix/grid" });
  const bad = blocked[0] + "/review";
  assert.throws(() => validateCheckout(bad, {}), /branch/i);
  assert.throws(() => validateCheckout("", { GITHUB_HEAD_REF: bad }), /branch/i);
  assert.throws(() => validateCheckout("", { GITHUB_REF: "refs/heads/" + bad }), /branch/i);
});
