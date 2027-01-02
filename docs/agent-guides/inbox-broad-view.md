## Inbox: Broad View

Broad View (`#broad`, the sidebar's row, G W) shows everything changed across the person's repositories on one page. On the left are the repositories, newest first: uncommitted changes, recent commits, then open threads. On the right is the picked change's diff, the newest one until the person picks. On a phone the diff is a screen over the list.

**What it lists.** Each repository appears once, however many projects reach it (worktrees, folders of one clone). Its name is the project at the clone itself.
- Uncommitted changes: one row per working tree (`folder` null: the project's own). Untracked files count as files, not lines.
- Commits: the last 20 within 14 days, on any local branch or detached worktree. Merges are left out, because they have no diff of their own.
- Threads: the window's own list, without the archived, done and snoozed ones. Needs you comes first, then Working. A project that is no repository keeps its threads in a group of its own.

**Git's budget** (`packages/server/inbox-broad-view.ts`). Nothing runs until the page asks. A read takes at most 40 projects, 6 git commands at once, 3 s a command and 6 s in all, and one answer serves every window for 5 s. The window asks again every 15 s while it shows. What git could not read in time is said (`unread`, `partial`), never shown as no changes. Every command is offline and read only (`localWorkGit`).

**Linked machines.** The window reads each linked Inbox that says the mark `broad-view`, through its forward, and asks that machine for its diffs. A machine without the mark has only its threads here until it updates.

**Where the code is.**
- `packages/core/inbox-broad-view.ts`: the wire types. The two routes are in [Server API](server-and-storage.md).
- `packages/inbox/broad/`: `broadModel.ts` groups (pure), `broadRead.ts` reads, `broadRoute.ts` is the address, `BroadPage.tsx` draws. `pulls/PatchFiles.tsx` draws a diff here and in Reviews' "On this computer".
- Tests: `inbox-broad-view.test.ts` (git), `inbox-broad-view-linked.test.ts` (the routes, two linked Inboxes both ways), `broadPage.test.tsx` (DOM).
