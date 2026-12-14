// The change's mechanics, end to end, in a throwaway repository made by run.mjs (npm run
// test:change): start (with the stand-in agent), refine, accept, a lesson kept and read, revert,
// two candidates taken and composed. Run from <tmp>/repo/apps/web, so CODE_ROOT is that repository.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const lib = process.argv[2];
const { pathToFileURL } = await import("node:url");
const ch = await import(pathToFileURL(path.join(lib, "change.ts")).href);
const root = path.resolve(process.cwd(), "..", "..");
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim();
const wait = async (id) => {
  for (let i = 0; i < 60; i++) {
    const r = await ch.readChange(id);
    if (r.state !== "running") return r;
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error("the stand-in never finished");
};

let r = await ch.startChange("Shorten the crux sentence", ["packages/tutor/config/harness/tutor/open-gloss.md"], "sonnet");
assert.equal(r.state, "running");
assert.ok(existsSync(ch.WORKTREE), "the change has its own worktree");
await assert.rejects(ch.startChange("another", [], "sonnet"), /already open/);
r = await wait(r.id);
assert.equal(r.state, "ready", r.error ?? "");
assert.deepEqual(r.files.map((f) => f.path), ["packages/tutor/config/harness/tutor/open-gloss.md"]);
assert.ok(r.probeable);
assert.equal(r.summary, "Kept the crux under 20 words.");
assert.deepEqual(r.steps.map((s) => s.kind), ["read", "said", "edit"]);
assert.ok(!readFileSync(path.join(root, "packages/tutor/config/harness/tutor/open-gloss.md"), "utf8").includes("under 20 words"), "the checkout is untouched before accepting");
const diff = await ch.changeDiff();
assert.ok(diff[0].patch.split("\n").some((l) => l.startsWith("+") && l.includes("in under 20 words")));
assert.equal(r.session, "stub-session-1", "the agent's session is kept");

// Refined in conversation: the same session goes on in the same copy.
r = await ch.refineChange(r.id, "Shorter still: under 15 words.");
assert.equal(r.state, "running");
assert.equal(r.rounds, 2);
r = await wait(r.id);
assert.equal(r.state, "ready", r.error ?? "");
assert.equal(r.summary, "Kept the crux under 15 words now.");
assert.ok(Math.abs(r.cost_usd - 0.015) < 1e-9, `both rounds' cost: ${r.cost_usd}`);
assert.ok(r.steps.some((s) => s.kind === "asked" && s.what.startsWith("Shorter still")), "your words are among the steps");
assert.deepEqual(r.files.map((f) => f.path), ["packages/tutor/config/harness/tutor/open-gloss.md"]);
assert.ok((await ch.changeDiff())[0].patch.includes("in under 15 words"), "the diff is both rounds together");

const before = git("rev-parse", "HEAD");
r = await ch.acceptChange(r.id);
assert.equal(r.state, "accepted");
assert.notEqual(git("rev-parse", "HEAD"), before, "accepting commits into the checkout");
assert.ok(readFileSync(path.join(root, "packages/tutor/config/harness/tutor/open-gloss.md"), "utf8").includes("under 15 words"));
assert.ok(!existsSync(ch.WORKTREE), "the worktree is gone");
assert.ok(!git("branch", "--list", r.branch), "its branch is gone");
assert.match(git("log", "-1", "--format=%s"), /^change: Shorten the crux sentence/);

// The decision leaves a lesson: drafted, then kept into the library and committed.
for (let i = 0; i < 60 && (await ch.readChange(r.id)).lesson?.state === "reflecting"; i++) await new Promise((res) => setTimeout(res, 250));
r = await ch.readChange(r.id);
assert.equal(r.lesson.state, "drafted", JSON.stringify(r.lesson));
assert.equal(r.lesson.verdict, "unmeasured");
assert.equal(r.lesson.title, "Short crux sentences hold");
r = await ch.keepLesson(r.id);
assert.equal(r.lesson.state, "kept");
assert.ok(existsSync(path.join(root, r.lesson.file)));
assert.match(git("log", "-1", "--format=%s"), /^agent: a lesson kept/);
assert.match(readFileSync(path.join(root, ".agent/library/INDEX.md"), "utf8"), /Short crux sentences hold\]\(.*\) — accepted, unmeasured/);

// The next change near it reads it.
let s = await ch.startChange("Shorten the crux again", ["packages/tutor/config/harness/tutor/open-gloss.md"], "opus");
assert.ok(s.reads.some((x) => /^library: \d+ lessons?$/.test(x)), s.reads.join(", "));
assert.ok(s.reads.includes("skill edit-a-prompt"));
s = await wait(s.id);
s = await ch.revertChange(s.id);
assert.equal(s.state, "reverted");
assert.ok(!existsSync(ch.WORKTREE));
assert.equal((await ch.listChanges()).length, 2);
assert.equal(await ch.openChange(), null);

// Two candidates, then take one.
const waitFor = async (id, state) => {
  for (let i = 0; i < 80; i++) {
    const x = await ch.readChange(id);
    if (x.state === state) return x;
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`never reached ${state}`);
};
let t = await ch.startChange("Shorten the crux, two ways", ["packages/tutor/config/harness/tutor/open-gloss.md"], "sonnet", true);
assert.equal(t.state, "proposing");
assert.equal(t.candidates.length, 2);
assert.ok(t.candidates.every((k) => existsSync(k.dir)), "each candidate has its own copy");
t = await waitFor(t.id, "proposed");
assert.ok(t.candidates.every((k) => k.done && k.files.length === 1), JSON.stringify(t.candidates.map((k) => k.files)));
assert.ok(Math.abs(t.cost_usd - 0.02) < 1e-9, `both candidates' cost: ${t.cost_usd}`);
const candDiff = await ch.changeDiff(t.candidates[0].dir);
assert.ok(candDiff[0].patch.includes("in under 20 words"), "a candidate's diff is its own");
t = await ch.takeCandidate(t.id, "a");
assert.equal(t.state, "ready");
assert.equal(t.from, "took a");
assert.deepEqual(t.files.map((f) => f.path), ["packages/tutor/config/harness/tutor/open-gloss.md"]);
assert.ok((await ch.changeDiff())[0].patch.includes("in under 20 words"), "the taken candidate is now the change");
t = await ch.acceptChange(t.id);
assert.equal(t.state, "accepted");
assert.ok(t.candidates.every((k) => !existsSync(k.dir)), "accepting removes the candidates' copies too");
assert.ok(!git("branch", "--list", "change/*"), "and every change branch");
for (let i = 0; i < 60 && (await ch.readChange(t.id)).lesson?.state === "reflecting"; i++) await new Promise((res) => setTimeout(res, 250));
t = await ch.keepLesson(t.id);
assert.match(readFileSync(path.join(root, t.lesson.file), "utf8"), /^from: took a from A \(the general way\) and B \(the narrow way\)$/m, "the lesson knows which candidate was taken");

// Two candidates, then compose: a third run in the change's own copy.
let u = await ch.startChange("Shorten it once more, two ways", [], "sonnet", true);
u = await waitFor(u.id, "proposed");
u = await ch.composeChange(u.id);
assert.equal(u.state, "running");
assert.equal(u.from, "composed");
u = await wait(u.id);
assert.equal(u.state, "ready", u.error ?? "");
u = await ch.revertChange(u.id);
assert.ok(!existsSync(ch.WORKTREE) && u.candidates.every((k) => !existsSync(k.dir)), "reverting removes every copy");
assert.ok(!git("branch", "--list", "change/*"));
// A change that adds a workflow version: accepting it finds the version, and one switch puts it in use.
let v = await ch.startChange("Add a tutor version", [], "sonnet");
v = await wait(v.id);
assert.equal(v.state, "ready", v.error ?? "");
v = await ch.acceptChange(v.id);
assert.deepEqual(v.versions, [{ task: "tutor", version: "v2" }]);
const act = () => JSON.parse(readFileSync(path.join(root, "services/ingest/pipeline/workflows/active.json"), "utf8"));
assert.equal(act()["tutor.crux"], "v1", "accepting does not put it in use");
const used = await ch.useVersion("tutor.crux", "v2", v.id);
assert.equal(used.was, "v1");
assert.equal(act()["tutor.crux"], "v2");
assert.equal(act().tutor, "v1", "only the one line");
assert.match(git("log", "-1", "--format=%s"), /^workflows: tutor\.crux in use is v2 \(was v1\)/);
assert.equal((await ch.readChange(v.id)).versions[0].used, "tutor.crux");
await assert.rejects(ch.useVersion("tutor", "v9"), /no version v9/);
console.log("change mechanics: start, diff, accept, the lesson kept and read by the next change, revert, two candidates taken and composed, a new version put in use: all ok");
