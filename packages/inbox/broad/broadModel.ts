/**
 * Broad View's groups: each repository with its changes (packages/core/inbox-broad-view.ts) and the open threads of its
 * projects, from the list the window already holds. A project that is no repository keeps its threads in a group of its
 * own. A group with no change, nothing waiting on the person and no thread moved lately is left out. Pure.
 */
import { inboxSectionWaitsOnPerson, type InboxBroadAnswer, type InboxBroadChange, type InboxListRow } from '@plannotator/core/inbox-types';
import type { ViewAgent } from '../agentsView/model';
import { rowTimeIso } from '../rowDelivery';

/** A thread idle longer than this keeps no group on the page by itself: as far back as the commits go (BROAD_DAYS). */
const QUIET_MS = 14 * 86_400_000;

export interface BroadThread {
  row: InboxListRow;
  agent: ViewAgent | null;
  state: 'waiting' | 'working' | 'quiet';
  at: string;
}

export interface BroadGroup {
  /** The project its diffs are read through, and its icon's. */
  project: string;
  name: string;
  /** The linked computer it is on; null: this one. */
  machine: string | null;
  branch: string | null;
  /** Git could not read all of its changes in time. */
  partial: boolean;
  changes: InboxBroadChange[];
  threads: BroadThread[];
}

export interface BroadRead {
  machine: string | null;
  answer: InboxBroadAnswer;
}

const RANK: Record<BroadThread['state'], number> = { waiting: 0, working: 1, quiet: 2 };

/** The newest first: a repository by its newest change or thread. */
export function broadGroups(reads: readonly BroadRead[], rows: readonly InboxListRow[], agentOf: (row: InboxListRow) => ViewAgent | null, now: number): BroadGroup[] {
  const groups: BroadGroup[] = [];
  const byProject = new Map<string, BroadGroup>();
  for (const { machine, answer } of reads) {
    for (const repo of answer.repos) {
      const group: BroadGroup = { project: repo.project_id, name: repo.name, machine, branch: repo.branch, partial: repo.partial, changes: repo.changes, threads: [] };
      groups.push(group);
      for (const id of repo.project_ids) byProject.set(id, group);
    }
  }
  for (const row of rows) {
    if (row.resolved_at || row.done || row.snoozed) continue;
    let group = byProject.get(row.project.id);
    if (!group) {
      group = { project: row.project.id, name: row.project.name, machine: row.machine ?? null, branch: null, partial: false, changes: [], threads: [] };
      groups.push(group);
      byProject.set(row.project.id, group);
    }
    const agent = agentOf(row);
    const state = inboxSectionWaitsOnPerson(row.section) ? 'waiting' : agent?.state === 'working' || row.run === 'working' || row.run === 'starting' ? 'working' : 'quiet';
    group.threads.push({ row, agent, state, at: rowTimeIso(row) });
  }
  const newest = (group: BroadGroup) => [...group.changes, ...group.threads].reduce((at, each) => (each.at > at ? each.at : at), '');
  const since = new Date(now - QUIET_MS).toISOString();
  return groups
    .filter((group) => group.changes.length > 0 || group.threads.some((thread) => thread.state !== 'quiet' || thread.at >= since))
    .map((group) => {
      group.threads.sort((a, b) => RANK[a.state] - RANK[b.state] || b.at.localeCompare(a.at));
      return { group, at: newest(group) };
    })
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(({ group }) => group);
}
