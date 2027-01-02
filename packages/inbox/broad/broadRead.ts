/**
 * Broad View's reads (packages/core/inbox-broad-view.ts): what changed on this computer and on each linked one that
 * answers it, again every `BROAD_POLL_MS` while the tab shows, and a change's diff from the computer that has it.
 */
import { useSyncExternalStore } from 'react';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { inboxBroadKey, type InboxBroadAnswer, type InboxBroadDiff } from '@plannotator/core/inbox-types';
import { get } from '../api';
import { shownInbox } from '../inboxes/current';
import { inboxUrl, linkedMachinesRev, linkedMachinesWith, onLinkedMachines, rememberMachine } from '../inboxUrl';
import type { BroadOpen } from './broadRoute';

const BROAD_POLL_MS = 15_000;

/** One computer's answer; `machine` null: this one. */
export interface BroadSource {
  machine: string | null;
  answer: InboxBroadAnswer | null;
  failed: boolean;
}

export function useBroadSources(): BroadSource[] {
  useSyncExternalStore(onLinkedMachines, linkedMachinesRev, linkedMachinesRev);
  const machines = [null, ...linkedMachinesWith('broad-view')];
  const inbox = shownInbox()?.id ?? null;
  const reads = useQueries({
    queries: machines.map((machine) => ({
      queryKey: ['inbox-broad', inbox, machine],
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const answer = await get<InboxBroadAnswer>(inboxUrl('/broad', undefined, machine), signal);
        rememberMachine(answer.repos.flatMap((repo) => repo.project_ids), machine);
        return answer;
      },
      refetchInterval: BROAD_POLL_MS,
      refetchOnMount: 'always' as const,
      refetchOnWindowFocus: 'always' as const,
    })),
  });
  return machines.map((machine, i) => ({ machine, answer: reads[i]!.data ?? null, failed: reads[i]!.isError }));
}

/** `rev`: the state of uncommitted changes the diff is of; a commit's never changes. */
export function useBroadDiff(open: BroadOpen, machine: string | null, rev: string) {
  return useQuery({
    queryKey: ['inbox-broad-diff', machine, open.project, inboxBroadKey(open), rev],
    // The same change, edited since: its diff stays on screen until the new one is read (the pane is keyed by the change).
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => {
      const query = new URLSearchParams({ project: open.project });
      if (open.kind === 'commit') query.set('commit', open.sha);
      else if (open.folder) query.set('folder', open.folder);
      return get<InboxBroadDiff>(inboxUrl('/broad/diff', query.toString(), machine), signal);
    },
    staleTime: open.kind === 'commit' ? Infinity : 0,
    gcTime: 60_000,
  });
}
