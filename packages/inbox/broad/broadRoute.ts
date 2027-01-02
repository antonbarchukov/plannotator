/**
 * Broad View in the address: `#broad`, and the change whose diff is open, `#broad&project=prj_…&commit=<sha>` or
 * `&uncommitted` (the project's own folder; `&uncommitted=<folder>` a worktree's). App's routeOf and hashOf read and
 * write it through here.
 */
import { inboxBroadShaOk, type InboxBroadRef } from '@plannotator/core/inbox-types';

export type BroadOpen = InboxBroadRef & { project: string };

export function broadRouteOf(params: URLSearchParams): BroadOpen | null {
  const project = params.get('project');
  if (!project) return null;
  const sha = params.get('commit');
  if (inboxBroadShaOk(sha)) return { project, kind: 'commit', sha };
  return params.has('uncommitted') ? { project, kind: 'uncommitted', folder: params.get('uncommitted') || null } : null;
}

export function broadHashOf(open: BroadOpen | null | undefined): string {
  if (!open) return 'broad';
  const change = open.kind === 'commit' ? `commit=${open.sha}` : open.folder ? `uncommitted=${encodeURIComponent(open.folder)}` : 'uncommitted';
  return `broad&project=${encodeURIComponent(open.project)}&${change}`;
}
