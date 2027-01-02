/**
 * Broad View's routes (`GET /api/inbox/broad`, `/broad/diff`), here and on a linked machine: two real Inboxes linked both
 * ways through the CLI pairing, every proof made both ways. What regresses: a linked machine's repositories missing from
 * the page or their code not opening; code read by an agent's or a script's bare call, another site, or the door without
 * the window's mark; a commit that is no commit id, or a folder that is no worktree of the project, reaching git.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createInboxWorld, destroyInboxWorld, registry, removeStubbedHtml, stubBuiltHtml, waitFor, worldEnv, type InboxWorld } from "../../tests/helpers/inbox-world";
import { realProcessTimeout } from "../../tests/helpers/real-process-timeout";
realProcessTimeout();

type Json = Record<string, any>;
interface Machine {
  w: InboxWorld;
  name: string;
  id: string;
  project: string;
  sha: string;
}

const base = (m: Machine) => `http://127.0.0.1:${registry(m.w).port}`;
const gitIn = (dir: string, ...args: string[]) => {
  const run = Bun.spawnSync(["git", "-c", "user.name=Ada", "-c", "user.email=ada@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: dir, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
  if (run.exitCode !== 0) throw new Error(run.stderr.toString());
  return run.stdout.toString().trim();
};
function cli(m: Machine, ...args: string[]) {
  const run = Bun.spawnSync([join(m.w.bin, "plannotator"), "inbox", ...args], { env: { ...(process.env as Record<string, string>), ...worldEnv(m.w), PLANNOTATOR_UPDATE_CHECK: "0", PLANNOTATOR_INBOX_NOTES: "0" }, cwd: m.w.root });
  if (run.exitCode !== 0) throw new Error(`inbox ${args[0]} failed: ${run.stderr.toString()}`);
  return run.stdout.toString();
}
/** The window's own read, and the same read as a program makes it. */
const read = (m: Machine, path: string, headers: Record<string, string> = { "Sec-Fetch-Site": "same-origin" }) => fetch(`${base(m)}${path}`, { headers });
const body = async (m: Machine, path: string) => (await (await read(m, path)).json()) as Json;

describe("Broad View, two Inboxes linked both ways", () => {
  let stubs: string[] = [];
  let A: Machine;
  let B: Machine;

  beforeAll(async () => {
    stubs = stubBuiltHtml();
    const machines: Machine[] = [];
    for (const name of ["MacBook", "Mini"]) {
      const w = createInboxWorld(`plannotator-broad-${name.toLowerCase()}-`, `broad-${name}`, "broad");
      const m: Machine = { w, name, id: "", project: "", sha: "" };
      if (!existsSync(join(w.project, ".git"))) gitIn(w.project, "init", "-q", "-b", "main");
      writeFileSync(join(w.project, "retry.ts"), `export const on = "${name}";\n`);
      gitIn(w.project, "add", "retry.ts");
      gitIn(w.project, "commit", "-q", "-m", `Retry on ${name}`);
      m.sha = gitIn(w.project, "rev-parse", "HEAD");
      const tree = join(w.root, "side-tree");
      gitIn(w.project, "worktree", "add", "-q", "-b", "side", tree);
      writeFileSync(join(tree, "retry.ts"), `export const on = "${name} side";\n`);
      cli(m, "--background");
      m.id = (await body(m, "/api/inbox/health")).inbox_id;
      const client = new Client({ name: "broad-view", version: "1.0.0" });
      await client.connect(new StreamableHTTPClientTransport(new URL(`${base(m)}/mcp`)));
      await client.callTool({ name: "send_message", arguments: { body: "Working on retries.", project_path: w.project, agent_session: `ses-${name}`, agent_host: "claude-code" } });
      await client.close().catch(() => {});
      m.project = ((await body(m, "/api/inbox/projects")).projects as Json[]).find((p) => realpathSync(p.root) === realpathSync(w.project))!.id;
      machines.push(m);
    }
    [A, B] = machines as [Machine, Machine];
    cli(A, "link", cli(B, "link", "--offer").trim(), "--address", base(B), "--back", base(A));
    for (const [here, there] of [[A, B], [B, A]] as const) {
      await waitFor(`${here.name} reads ${there.name}`, async () => (await read(here, `/api/inbox/m/${there.id}/broad`)).status === 200, 30_000);
    }
  }, 90_000);

  afterAll(async () => {
    for (const m of [A, B]) if (m) await destroyInboxWorld(m.w);
    removeStubbedHtml(stubs);
  });

  test("the page reads this machine's and the other's repositories, and opens a commit and a worktree's changes on each", async () => {
    for (const [here, there] of [[A, B], [B, A], [A, A], [B, B]] as const) {
      const at = here === there ? "/api/inbox" : `/api/inbox/m/${there.id}`;
      const { repos, unread } = await body(here, `${at}/broad`);
      expect(unread).toEqual([]);
      const repo = (repos as Json[]).find((each) => each.project_id === there.project)!;
      expect(repo.changes.find((change: Json) => change.sha === there.sha)).toMatchObject({ kind: "commit", subject: `Retry on ${there.name}` });
      const side = repo.changes.find((change: Json) => change.kind === "uncommitted" && change.folder);
      expect(side).toMatchObject({ branch: "side", files: 1, additions: 1, deletions: 1 });
      const diff = (query: Record<string, string>) => body(here, `${at}/broad/diff?${new URLSearchParams({ project: there.project, ...query })}`);
      expect((await diff({ commit: there.sha })).patch).toContain(`+export const on = "${there.name}";`);
      expect((await diff({ folder: side.folder })).patch).toContain(`+export const on = "${there.name} side";`);
    }
  }, 30_000);

  test("only the window reads it: a bare call, another site, and the door without the window's mark are refused", async () => {
    for (const path of ["/broad", `/broad/diff?project=${B.project}&commit=${B.sha}`]) {
      for (const at of [`${base(B)}/api/inbox${path}`, `${base(A)}/api/inbox/m/${B.id}${path}`]) {
        const bare = await fetch(at);
        expect([at, bare.status, ((await bare.json()) as Json).code]).toEqual([at, 403, "window_only"]);
        const cross = await fetch(at, { headers: { Origin: "https://example.com", "Sec-Fetch-Site": "cross-site" } });
        expect([at, cross.status]).toEqual([at, 403]);
      }
    }
  });

  test("what is no commit id, no worktree of the project or no project here never reaches git", async () => {
    const outside = join(B.w.root, "elsewhere");
    mkdirSync(outside, { recursive: true });
    for (const query of [{ commit: "--output=/tmp/x" }, { commit: "HEAD" }, { commit: B.sha, folder: outside }, { folder: outside }, { project: "prj_none" }] as Record<string, string>[]) {
      const res = await read(B, `/api/inbox/broad/diff?${new URLSearchParams({ project: B.project, ...query })}`);
      expect([query, res.status]).toEqual([query, 400]);
    }
  });
});
