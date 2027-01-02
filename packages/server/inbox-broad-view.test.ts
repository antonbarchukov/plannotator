/**
 * Broad View's git reads (inbox-broad-view.ts), on scratch repositories. What regresses:
 *  - a commit missing because it is on a branch nobody has checked out or in a detached worktree, or named by the wrong
 *    branch; a worktree's uncommitted changes missing, or said to be the project's own folder's;
 *  - one repository listed once per project in it;
 *  - a folder that is slow or gone holding up the page, or read as "nothing changed";
 *  - more git at once than the cap, git running again within one answer's life, or git reaching the network;
 *  - a commit's diff with anything but that commit's own changes, or past the size cap sent whole.
 */
import { afterEach, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InboxBroadChange, InboxProject } from "@plannotator/core/inbox-types";
import type { ReviewGitRuntime } from "@plannotator/shared/review-core";
import { BranchDiffTooLarge } from "./inbox-branch-reports";
import { BROAD_CACHE_MS, BROAD_COMMAND_MS, BROAD_COMMITS_MAX, BROAD_PARALLEL, createInboxBroadView } from "./inbox-broad-view";
import { runtime } from "./git";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const HOUR = 3_600;
const now = Math.floor(Date.now() / 1000);

function git(repo: string, args: string[], env: Record<string, string> = {}): string {
  const result = spawnSync("git", ["-C", repo, "-c", "user.name=Ada", "-c", "user.email=ada@example.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf-8", env: { ...process.env, ...env } });
  if (result.status !== 0) throw new Error(result.stderr || `git ${args.join(" ")} failed`);
  return result.stdout.trim();
}
function commit(repo: string, file: string, text: string, hoursAgo: number): string {
  writeFileSync(join(repo, file), text);
  git(repo, ["add", file]);
  const date = `@${now - hoursAgo * HOUR} +0000`;
  git(repo, ["commit", "--quiet", "-m", `Add ${file}`], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
  return git(repo, ["rev-parse", "HEAD"]);
}
function folder(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "broad-view-")));
  made.push(dir);
  return dir;
}
function repository(): string {
  const repo = folder();
  git(repo, ["init", "--quiet", "-b", "main"]);
  git(repo, ["remote", "add", "origin", "https://example.invalid/ada/never.git"]);
  commit(repo, "base.ts", "export const a = 1;\n", 40 * 24);
  return repo;
}
const project = (id: string, root: string): InboxProject => ({ id, key: `${id}-k`, name: id, root, created_at: "2026-11-01T00:00:00.000Z" });
const all = () => true;
const view = (projects: InboxProject[], given: ReviewGitRuntime = runtime, clock?: () => number) => createInboxBroadView({ runtime: given, projects: () => projects, now: clock });
const commits = (changes: InboxBroadChange[]) => changes.flatMap((change) => (change.kind === "commit" ? [change] : []));
const uncommitted = (changes: InboxBroadChange[]) => changes.flatMap((change) => (change.kind === "uncommitted" ? [change] : []));

test("a repository's commits on every branch and detached worktree, and each working tree's changes, once however many projects reach it", async () => {
  const repo = repository();
  const onMain = commit(repo, "main.ts", "1\n2\n", 5);
  git(repo, ["checkout", "--quiet", "-b", "feat/side"]);
  const onSide = commit(repo, "side.ts", "1\n", 3);
  git(repo, ["checkout", "--quiet", "main"]);
  const tree = join(folder(), "detached");
  git(repo, ["worktree", "add", "--quiet", "--detach", tree, "main"]);
  const onNone = commit(tree, "loose.ts", "1\n", 1);
  writeFileSync(join(tree, "loose.ts"), "2\n");
  writeFileSync(join(repo, "base.ts"), "export const a = 2;\nexport const b = 3;\n");
  writeFileSync(join(repo, "new.ts"), "new\n");

  const { repos, unread } = await view([project("prj_tree", tree), project("prj_repo", repo)]).list(all);
  expect(unread).toEqual([]);
  expect(repos).toHaveLength(1);
  const [found] = repos;
  // Named by the clone itself, though the worktree is the newer project.
  expect({ ...found, changes: undefined }).toMatchObject({ project_id: "prj_repo", project_ids: ["prj_tree", "prj_repo"], branch: "main", partial: false });
  expect(commits(found!.changes).map(({ sha, branch, files, additions }) => [sha, branch, files, additions])).toEqual([
    [onNone, null, 1, 1],
    [onSide, "feat/side", 1, 1],
    [onMain, "main", 1, 2],
  ]);
  const edits = uncommitted(found!.changes);
  expect(edits.find((change) => change.folder === null)).toMatchObject({ branch: "main", files: 2, additions: 2, deletions: 1 });
  expect(edits.filter((change) => change.folder !== null).map((change) => [realpathSync(change.folder!), change.files])).toEqual([[realpathSync(tree), 1]]);
});

test("before the first commit: the new files, and no failure", async () => {
  const repo = folder();
  git(repo, ["init", "--quiet", "-b", "main"]);
  writeFileSync(join(repo, "first.ts"), "1\n");
  const { repos, unread } = await view([project("prj_new", repo)]).list(all);
  expect(unread).toEqual([]);
  expect(repos[0]!.changes).toMatchObject([{ kind: "uncommitted", folder: null, files: 1 }]);
});

test("the newest commits only, and none older than the window", async () => {
  const repo = repository();
  for (let i = 0; i < BROAD_COMMITS_MAX + 3; i++) commit(repo, `f${i}.ts`, "1\n", 30 - i);
  const { repos } = await view([project("prj_repo", repo)]).list(all);
  const found = commits(repos[0]!.changes);
  expect(found).toHaveLength(BROAD_COMMITS_MAX);
  expect(found[0]!.subject).toBe(`Add f${BROAD_COMMITS_MAX + 2}.ts`);
});

test("git is bounded: few commands at once, each with a short limit, none to the network, one read for every window", async () => {
  const projects = Array.from({ length: 5 }, (_, i) => project(`prj_${i}`, repository()));
  let running = 0;
  let most = 0;
  const asked: { args: string[]; timeoutMs?: number }[] = [];
  const counted: ReviewGitRuntime = {
    ...runtime,
    runGit: async (args, options) => {
      asked.push({ args, timeoutMs: options?.timeoutMs });
      most = Math.max(most, ++running);
      try {
        return await runtime.runGit(args, options);
      } finally {
        running -= 1;
      }
    },
  };
  let clock = Date.now();
  const broad = view(projects, counted, () => clock);
  expect(asked).toEqual([]);
  await Promise.all([broad.list(all), broad.list(all)]);
  const once = asked.length;
  expect(most).toBeLessThanOrEqual(BROAD_PARALLEL);
  // `--version`: every offline git's own check, once for the whole Inbox (inbox-branch-reports.ts).
  expect(asked.filter(({ args, timeoutMs }) => args[0] !== "--version" && (!timeoutMs || timeoutMs > BROAD_COMMAND_MS))).toEqual([]);
  expect(asked.filter(({ args }) => args.some((arg) => /^(fetch|pull|ls-remote|push|checkout|gc)$/.test(arg)))).toEqual([]);
  // Within the answer's life nothing runs again; each window is shown only its own Inbox's projects.
  expect((await broad.list((ids) => ids.includes("prj_2"))).repos.map((repo) => repo.project_id)).toEqual(["prj_2"]);
  expect(asked).toHaveLength(once);
  clock += BROAD_CACHE_MS;
  await broad.list(all);
  expect(asked.length).toBeGreaterThan(once);
});

test("a repository git is too slow in is named unread in time, never dropped as no repository, and the others are still shown", async () => {
  const stuck = repository();
  const fine = repository();
  commit(fine, "fine.ts", "1\n", 1);
  // As the real runtime answers a command it killed at its limit, the clock moved there instead of waiting.
  const real = performance.now.bind(performance);
  let passed = 0;
  const clock = spyOn(performance, "now").mockImplementation(() => real() + passed);
  const slow: ReviewGitRuntime = {
    ...runtime,
    runGit: async (args, options) => {
      if (options?.cwd !== stuck || args[0] === "--version") return runtime.runGit(args, options);
      passed += options.timeoutMs!;
      return { stdout: "", stderr: "", exitCode: 143 };
    },
  };
  const { repos, unread } = await view([project("prj_stuck", stuck), project("prj_fine", fine)], slow).list(all).finally(() => clock.mockRestore());
  expect(unread).toEqual([{ project_id: "prj_stuck", name: "prj_stuck" }]);
  expect(repos.map((repo) => [repo.project_id, commits(repo.changes).length])).toEqual([["prj_fine", 1]]);
});

test("a folder that is gone or is no repository is neither a repository nor unread", async () => {
  const { repos, unread } = await view([project("prj_gone", join(folder(), "gone")), project("prj_plain", folder())]).list(all);
  expect([repos, unread]).toEqual([[], []]);
});

test("a commit's diff is its own changes alone; too large, a missing commit and no repository are said", async () => {
  const repo = repository();
  const sha = commit(repo, "one.ts", "export const one = 1;\n", 2);
  commit(repo, "two.ts", "export const two = 2;\n", 1);
  writeFileSync(join(repo, "one.ts"), "edited\n");
  const broad = view([]);
  const patch = await broad.commit(project("prj_repo", repo), sha);
  expect(patch).toContain("+++ b/one.ts");
  expect(patch).toContain("+export const one = 1;");
  expect(patch).not.toMatch(/two\.ts|edited/);
  await expect(broad.commit(project("prj_repo", repo), "0".repeat(39) + "1")).rejects.toThrow("couldn't read commit");
  expect(await broad.commit(project("prj_plain", folder()), sha)).toBeNull();
  const huge: ReviewGitRuntime = { ...runtime, runGitBytes: async (args, options) => ({ ...(await runtime.runGitBytes!(args, options)), truncated: true }) };
  await expect(view([], huge).commit(project("prj_repo", repo), sha)).rejects.toBeInstanceOf(BranchDiffTooLarge);
});
