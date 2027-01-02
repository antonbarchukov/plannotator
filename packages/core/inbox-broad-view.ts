/**
 * Broad View: everything changed across the person's repositories on one page, the code first. For each repository the
 * Inbox knows on a computer: its working trees' uncommitted changes and its branches' recent commits. Read by the
 * window only (`GET /api/inbox/broad`, `GET /api/inbox/broad/diff`; packages/server/inbox-broad-view.ts), from this
 * computer and from each linked one that says the mark `broad-view`. The threads beside them are the window's own list.
 */

/** Lines and files a change touches. A new file git does not track yet is counted in `files`, not in the lines. */
interface InboxBroadSize {
  files: number;
  additions: number;
  deletions: number;
}

export type InboxBroadChange =
  /** A working tree's changes since its checked-out commit. `folder`: a worktree's path; null: the project's own checkout. */
  | ({ kind: "uncommitted"; folder: string | null; branch: string | null; at: string } & InboxBroadSize)
  /** `branch`: a branch the commit is on (the checked-out one when it is on that); null: on no branch. */
  | ({ kind: "commit"; sha: string; subject: string; author: string; branch: string | null; at: string } & InboxBroadSize);

export interface InboxBroadRepo {
  /** The project its diffs are read through. */
  project_id: string;
  /** Every Inbox project in this repository (its worktrees and folders), `project_id` among them. */
  project_ids: string[];
  name: string;
  /** What is checked out in the project's own folder: a branch, a short commit, or null before the first commit. */
  branch: string | null;
  /** The uncommitted changes, newest first, then the commits, newest first. */
  changes: InboxBroadChange[];
  /** Git could not read all of it in time: what is here is not everything. */
  partial: boolean;
}

/** `GET /api/inbox/broad`. */
export interface InboxBroadAnswer {
  repos: InboxBroadRepo[];
  /** Projects whose repository git could not read in time: never "nothing changed". */
  unread: { project_id: string; name: string }[];
}

/** `GET /api/inbox/broad/diff?project=&commit=<sha>`, or with `folder=` or neither: uncommitted changes. */
export interface InboxBroadDiff {
  patch: string;
}

/** A full commit id, the only form a diff is asked for by. */
export const inboxBroadShaOk = (sha: string | null | undefined): sha is string => !!sha && /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(sha);

/** What names a change in its repository. */
export type InboxBroadRef = { kind: "commit"; sha: string } | { kind: "uncommitted"; folder: string | null };

export const inboxBroadKey = (ref: InboxBroadRef): string => (ref.kind === "commit" ? ref.sha : `uncommitted:${ref.folder ?? ""}`);
