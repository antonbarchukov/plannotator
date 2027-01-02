/**
 * The quick capture's thread through a running Inbox (temp data dir, a stand-in dotfiles folder). What regresses if
 * this fails: feedback scattered over a new thread per capture (or two when two windows capture at once), landing in
 * an archived thread nobody sees, or a button offered where the project is not on this computer.
 */
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startInboxServer, type InboxServer } from "./inbox";

const roots: string[] = [];
const servers: InboxServer[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function inbox(withFolder: boolean) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "plannotator-harness-feedback-")));
  roots.push(root);
  const dir = join(root, "dotfiles");
  if (withFolder) mkdirSync(dir);
  const server = await startInboxServer({ dataDir: join(root, "data"), binaryPath: null, harnessFeedbackDir: dir });
  servers.push(server);
  const url = `http://127.0.0.1:${server.port}/api/inbox`;
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${url}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  const capture = async () => {
    const res = await post("/harness-feedback", {});
    expect(res.status).toBe(200);
    return (await res.json()) as { message_id: string; thread_id: string };
  };
  const settings = async () => (await (await fetch(`${url}/settings`)).json()) as { harness_feedback?: boolean };
  return { server, url, post, capture, settings };
}

test("every capture goes to one Harness feedback thread, two at once included, and its words land there", async () => {
  const { url, post, capture, settings } = await inbox(true);
  expect((await settings()).harness_feedback).toBe(true);
  const [first, second] = await Promise.all([capture(), capture()]);
  expect(second.thread_id).toBe(first.thread_id);

  for (const words of ["**Bad**\n\nIt asked twice.", "**Good**\n\nFast diff."]) {
    const { message_id } = await capture();
    expect((await post(`/messages/${message_id}/reply`, { idempotency_key: words, words, questions: [] })).status).toBe(200);
  }
  expect((await capture()).thread_id).toBe(first.thread_id);
  const thread = await (await fetch(`${url}/threads/${first.thread_id}`)).text();
  expect(thread).toContain("It asked twice.");
  expect(thread).toContain("Fast diff.");
});

test("an archived thread is left alone: the next capture starts a fresh one", async () => {
  const { post, capture } = await inbox(true);
  const old = await capture();
  expect((await post(`/messages/${old.message_id}/resolve`, { resolved: true })).status).toBe(200);
  expect((await capture()).thread_id).not.toBe(old.thread_id);
});

test("no dotfiles folder here: not offered, and a capture is a 404 that writes nothing", async () => {
  const { server, post, settings } = await inbox(false);
  expect((await settings()).harness_feedback).toBeUndefined();
  const res = await post("/harness-feedback", {});
  expect(res.status).toBe(404);
  expect(await res.json()).toMatchObject({ code: "project_not_found" });
  expect(server.store.listProjects()).toHaveLength(0);
});

test("another site's page cannot start the thread", async () => {
  const { server, post } = await inbox(true);
  expect((await post("/harness-feedback", {}, { Origin: "https://evil.example" })).status).toBe(403);
  expect(server.store.listProjects()).toHaveLength(0);
});
