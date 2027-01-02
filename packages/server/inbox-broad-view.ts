/**
 * Broad View's git reads (wire in packages/core/inbox-broad-view.ts): what changed lately in every repository the Inbox
 * knows on this computer, and the diff a row opens.
 *
 * - The list (`GET /api/inbox/broad`): each repository once, however many projects reach it (worktrees, folders of one
 *   clone), with its working trees' uncommitted changes and the last `BROAD_COMMITS_MAX` commits of the last
 *   `BROAD_DAYS` days on any local branch or detached worktree. Merges are left out: they have no diff of their own.
 * - The diff (`GET /api/inbox/broad/diff`): one commit's own diff; the uncommitted ones are the local review's reads
 *   (inbox-local-work.ts, inbox-local-refs.ts), so a change looks the same on both pages.
 * - Read only and offline, as every local read (`localWorkGit`).
 * - Cost: nothing runs until the page asks. At most `BROAD_PARALLEL` git commands at a time, each killed after
 *   `BROAD_COMMAND_MS`, and none past `BROAD_TOTAL_MS` from the start of the read: what was not read by then is said
 *   (`partial`, `unread`), never taken for "nothing changed". One answer serves every window for `BROAD_CACHE_MS`.
 */
import { readFile, realpath, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { InboxBroadAnswer, InboxBroadChange, InboxBroadRepo, InboxProject } from "@plannotator/core/inbox-types";
import { getWorktrees, type ReviewGitRuntime } from "@plannotator/shared/review-core";
import { BRANCH_DIFF_MAX_BYTES, BranchDiffTooLarge } from "./inbox-branch-reports";
import { checkedOut, isFolder, localWorkGit, readUncommitted, repoOf } from "./inbox-local-work";

export const BROAD_PROJECTS_MAX = 40;
export const BROAD_COMMITS_MAX = 20;
export const BROAD_DAYS = 14;
/** Working trees read per repository, the ones git touched last. */
export const BROAD_TREES_MAX = 16;
export const BROAD_PARALLEL = 6;
export const BROAD_COMMAND_MS = 3_000;
export const BROAD_TOTAL_MS = 6_000;
export const BROAD_CACHE_MS = 5_000;
const BROAD_DIFF_MS = 20_000;

const FIELD = "\u001f";
const RECORD = "\u001e";
const LATE = { stdout: "", stderr: "Out of time.", exitCode: 1 };

/**
 * `git` held to the page's budget: a few commands at a time, each cut short, none started or left running past `until`.
 * `onLate`: called when a command was cut short, since its failure alone reads as an answer ("no repository here").
 */
function budget(git: ReviewGitRuntime, until: number): (onLate: () => void) => ReviewGitRuntime {
  let free = BROAD_PARALLEL;
  const waiting: (() => void)[] = [];
  return (onLate) => ({
    ...git,
    runGit: async (args, options) => {
      if (free > 0) free -= 1;
      else {
        const turn = Promise.withResolvers<void>();
        waiting.push(turn.resolve);
        await turn.promise;
      }
      try {
        const began = performance.now();
        const limit = Math.min(BROAD_COMMAND_MS, until - began);
        const answer = limit <= 0 ? LATE : await git.runGit(args, { ...options, timeoutMs: limit });
        if (answer.exitCode !== 0 && performance.now() - began >= limit) onLate();
        return answer;
      } finally {
        const next = waiting.shift();
        if (next) next();
        else free += 1;
      }
    },
  });
}

/** `work`, or a rejection at `until`: a folder on a drive that stopped answering holds only itself. */
function by<T>(until: number, work: Promise<T>): Promise<T> {
  const late = Promise.withResolvers<never>();
  const timer = setTimeout(() => late.reject(new Error(LATE.stderr)), Math.max(0, until - performance.now()));
  return Promise.race([work, late.promise]).finally(() => clearTimeout(timer));
}

/** `3 files changed, 10 insertions(+), 2 deletions(-)`; git prints it in English whatever the locale. */
function sizeOf(shortstat: string): { files: number; additions: number; deletions: number } {
  const count = (word: string) => Number(new RegExp(`(\\d+) ${word}`).exec(shortstat)?.[1] ?? 0);
  return { files: count("file"), additions: count("insertion"), deletions: count("deletion") };
}

/** When git last wrote a working tree's index (an add, a commit, a checkout); 0 when it can't be told. */
async function touchedAt(tree: string): Promise<number> {
  const entry = join(tree, ".git");
  const link = await readFile(entry, "utf8").catch(() => null);
  const dir = link ? resolve(tree, link.replace(/^gitdir:\s*/, "").trim()) : entry;
  return (await stat(join(dir, "index")).catch(() => null))?.mtimeMs ?? 0;
}

interface Tree {
  path: string;
  /** Its checked-out commit when it is on no branch. */
  detached: string | null;
}

async function treesOf(git: ReviewGitRuntime, top: string): Promise<Tree[]> {
  const listed = await getWorktrees(git, top);
  // git always lists the folder it runs in: nothing means the command failed.
  if (listed.length === 0) throw new Error("git couldn't list the worktrees.");
  const here = await Promise.all(
    listed.map(async (tree) => (tree.path && !tree.bare && (await isFolder(tree.path)) ? [{ tree, at: await touchedAt(tree.path) }] : [])),
  );
  return here
    .flat()
    .sort((a, b) => b.at - a.at)
    .slice(0, BROAD_TREES_MAX)
    .map(({ tree }) => ({ path: tree.path, detached: !tree.branch && /^(?!0+$)[0-9a-f]{40,64}$/.test(tree.head) ? tree.head : null }));
}

async function readTree(git: ReviewGitRuntime, path: string, folder: string | null, now: number): Promise<InboxBroadChange | null> {
  const row = await readUncommitted(git, path, "", now);
  if (!row) return null;
  const [lines, added] = await Promise.all([
    // Fails before the first commit: every file is new then, and `ls-files` has the untracked ones.
    git.runGit(["diff", "--shortstat", "--no-ext-diff", "--no-textconv", "--ignore-submodules=dirty", "--end-of-options", "HEAD"], { cwd: path }),
    git.runGit(["ls-files", "--others", "--exclude-standard", "-z"], { cwd: path }),
  ]);
  const size = sizeOf(lines.stdout);
  const untracked = added.stdout.split("\0").filter(Boolean).length;
  return { kind: "uncommitted", folder, branch: row.branch, at: row.at, ...size, files: size.files + untracked };
}

async function readCommits(git: ReviewGitRuntime, top: string, detached: readonly string[], branch: string | null): Promise<InboxBroadChange[]> {
  const since = `--since=${BROAD_DAYS}.days.ago`;
  const [log, mine] = await Promise.all([
    git.runGit(
      ["log", "--ignore-missing", "--no-merges", `--max-count=${BROAD_COMMITS_MAX}`, since, "--shortstat", "--no-ext-diff", "--no-textconv", "--no-color", "--no-show-signature", `--format=${RECORD}%H${FIELD}%ct${FIELD}%S${FIELD}%an${FIELD}%s`, "--branches", "HEAD", ...detached],
      { cwd: top },
    ),
    git.runGit(["rev-list", "--ignore-missing", "--max-count=2000", since, "HEAD"], { cwd: top }),
  ]);
  if (log.exitCode !== 0) throw new Error("git couldn't read the commits.");
  // `%S` names what the walk reached the commit from: a branch it is on, or `HEAD` or a worktree's commit, which are
  // none. The checked-out branch is the clearer name when the commit is on that too.
  const onMine = new Set(mine.exitCode === 0 ? mine.stdout.split("\n") : []);
  const branchOf = (from: string) => (!from || from === "HEAD" || detached.includes(from) ? null : from.replace(/^refs\/heads\//, ""));
  return log.stdout
    .split(RECORD)
    .slice(1)
    .map((record) => {
      const [head = "", ...rest] = record.split("\n");
      const [sha = "", seconds = "", ref = "", author = "", subject = ""] = head.split(FIELD);
      return {
        kind: "commit",
        sha,
        subject: subject.slice(0, 300),
        author: author.slice(0, 100),
        branch: onMine.has(sha) ? branch : branchOf(ref),
        at: new Date((Number(seconds) || 0) * 1000).toISOString(),
        ...sizeOf(rest.join("\n")),
      };
    });
}

export interface InboxBroadViewOptions {
  runtime: ReviewGitRuntime;
  /** The projects a person sees, newest activity first. */
  projects: () => InboxProject[];
  now?: () => number;
}

export function createInboxBroadView({ runtime, projects: listed, now = Date.now }: InboxBroadViewOptions) {
  let kept: { at: number; answer: InboxBroadAnswer } | null = null;
  let reading: Promise<InboxBroadAnswer> | null = null;

  const readRepo = async (gitFor: ReturnType<typeof budget>, until: number, repo: { top: string; owner: InboxProject; ids: string[] }): Promise<InboxBroadRepo> => {
    let partial = false;
    const missed = () => void (partial = true);
    const git = gitFor(missed);
    const branch = await by(until, checkedOut(git, repo.top));
    const at = now();
    const uncommitted: InboxBroadChange[] = [];
    let commits: InboxBroadChange[] = [];
    const own = await realpath(repo.top).catch(() => repo.top);
    const trees = await by(until, treesOf(git, repo.top)).catch((): Tree[] => (missed(), [{ path: repo.top, detached: null }]));
    await Promise.all([
      ...trees.map(async (tree) => {
        const real = await realpath(tree.path).catch(() => tree.path);
        const row = await readTree(git, tree.path, real === own ? null : tree.path, at);
        if (row) uncommitted.push(row);
      }).map((job) => by(until, job).catch(missed)),
      by(until, readCommits(git, repo.top, trees.flatMap((tree) => tree.detached ?? []), branch)).then((read) => void (commits = read), missed),
    ]);
    uncommitted.sort((a, b) => b.at.localeCompare(a.at));
    return { project_id: repo.owner.id, project_ids: repo.ids, name: repo.owner.name, branch, changes: [...uncommitted, ...commits], partial };
  };

  const read = async (): Promise<InboxBroadAnswer> => {
    const until = performance.now() + BROAD_TOTAL_MS;
    const gitFor = budget(localWorkGit(runtime), until);
    const unread: InboxProject[] = [];
    const projects = listed().slice(0, BROAD_PROJECTS_MAX);
    const places = await Promise.all(
      projects.map(async (project) => {
        let late = false;
        const repo = await by(until, repoOf(gitFor(() => void (late = true)), project.root)).catch(() => ((late = true), null));
        if (!repo && late) unread.push(project);
        return repo && { project, ...repo };
      }),
    );
    // Each repository once, in the projects' order. Its owner names it: the project at the clone itself, else the first
    // at the top of a working tree, else the newest (a folder inside one).
    const repos = new Map<string, { top: string; owner: InboxProject; ids: string[]; rank: number }>();
    for (const place of places) {
      if (!place) continue;
      const rank = resolve(place.project.root) !== place.top ? 0 : place.common === join(place.top, ".git") ? 2 : 1;
      const repo = repos.get(place.common);
      if (!repo) repos.set(place.common, { top: place.top, owner: place.project, ids: [place.project.id], rank });
      else {
        repo.ids.push(place.project.id);
        if (rank > repo.rank) Object.assign(repo, { top: place.top, owner: place.project, rank });
      }
    }
    const answered = await Promise.all([...repos.values()].map((repo) => readRepo(gitFor, until, repo).catch(() => (unread.push(repo.owner), null))));
    return { repos: answered.filter((repo) => repo !== null), unread: unread.map(({ id, name }) => ({ project_id: id, name })) };
  };

  return {
    /** What changed, for the projects `isIn` keeps (a window's Inbox). */
    async list(isIn: (projects: readonly string[]) => boolean): Promise<InboxBroadAnswer> {
      if (!kept || now() - kept.at >= BROAD_CACHE_MS) {
        reading ??= read().then((answer) => {
          kept = { at: now(), answer };
          return answer;
        }).finally(() => {
          reading = null;
        });
        await reading;
      }
      const { repos, unread } = kept!.answer;
      return { repos: repos.filter((repo) => isIn(repo.project_ids)), unread: unread.filter((project) => isIn([project.project_id])) };
    },
    /**
     * One commit's own diff (`sha` checked by the caller). Null: the folder is no repository here. Throws a sentence when
     * git can't read it, `BranchDiffTooLarge` past `BRANCH_DIFF_MAX_BYTES`.
     */
    async commit(project: InboxProject, sha: string): Promise<string | null> {
      const git = localWorkGit(runtime);
      const repo = await repoOf(git, project.root);
      if (!repo) return null;
      const args = ["show", "--format=", "--no-ext-diff", "--no-textconv", "--no-color", "--no-show-signature", "--no-relative", "--src-prefix=a/", "--dst-prefix=b/", "--end-of-options", `${sha}^{commit}`];
      const options = { cwd: repo.top, timeoutMs: BROAD_DIFF_MS, maxOutputBytes: BRANCH_DIFF_MAX_BYTES };
      const answer = git.runGitBytes ? await git.runGitBytes(args, options) : await git.runGit(args, options);
      if (answer.truncated) throw new BranchDiffTooLarge();
      if (answer.exitCode !== 0) throw new Error(`git couldn't read commit ${sha.slice(0, 7)} in this project's folder.`);
      return typeof answer.stdout === "string" ? answer.stdout : new TextDecoder().decode(answer.stdout);
    },
  };
}
