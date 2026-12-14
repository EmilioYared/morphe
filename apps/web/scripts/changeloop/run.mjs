// The change loop end to end with a stand-in for the claude CLI, in a throwaway repository:
// start, refine, accept, a lesson kept and read by the next change, revert, two candidates taken
// and composed. No model is called and nothing outside the temporary folder is touched.
//
//   npm run test:change        (from apps/web)
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "..", "..");
const real = path.resolve(web, "..", "..");
const tmp = mkdtempSync(path.join(os.tmpdir(), "ke-changeloop-"));
const repo = path.join(tmp, "repo");
const id = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
let code = 1;
try {
  const gloss = "packages/tutor/config/harness/tutor/open-gloss.md";
  mkdirSync(path.join(repo, path.dirname(gloss)), { recursive: true });
  mkdirSync(path.join(repo, "apps", "web"), { recursive: true });
  cpSync(path.join(real, gloss), path.join(repo, gloss));
  // The agent's harness as it is, without the record of changes already made.
  cpSync(path.join(real, ".agent"), path.join(repo, ".agent"), { recursive: true, filter: (p) => !p.includes(`${path.sep}changes`) });
  writeFileSync(path.join(repo, ".gitignore"), ".agent/changes/\n");
  const wf = path.join(repo, "services", "ingest", "pipeline", "workflows");
  mkdirSync(wf, { recursive: true });
  writeFileSync(path.join(wf, "tutor.py"), "def v1(inp, model, t):\n    return {}\n");
  writeFileSync(path.join(wf, "active.json"), JSON.stringify({ tutor: "v1", "tutor.crux": "v1" }, null, 1) + "\n");
  writeFileSync(path.join(repo, "apps", "web", ".keep"), "x\n");
  const git = (...a) => execFileSync("git", a, { cwd: repo, env: { ...process.env, ...id }, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  const r = spawnSync(
    process.execPath,
    ["--experimental-strip-types", path.join(here, "mechanics.mjs"), path.join(web, "src", "lib")],
    { cwd: path.join(repo, "apps", "web"), env: { ...process.env, ...id, KE_CLAUDE: `node:${path.join(here, "stub-claude.mjs")}` }, stdio: "inherit", timeout: 240_000 },
  );
  code = r.status ?? 1;
} finally {
  // The change's worktrees are siblings of the throwaway repository: all inside tmp.
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(code);
