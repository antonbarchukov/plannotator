/**
 * Broad View in the window. What regresses:
 *  - a repository missing its changes or its open threads, a thread in a worktree's project under a second group, or an
 *    archived, done or snoozed thread listed;
 *  - the page opening on no code, or a newer change taking the diff the person is reading;
 *  - a linked machine's repositories missing, or its diff asked of this one; a machine that fails taken for no changes;
 *  - an open change not in the address, or read back as another change;
 *  - on a phone, the diff beside the list instead of over it, or no way back.
 *
 * DOM-gated: runs under DOM_TESTS=1 (happy-dom), from tests/dom-test-list.txt.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { InboxBroadAnswer, InboxBroadRepo, InboxListRow } from '@plannotator/core/inbox-types';
import { broadGroups } from './broadModel';
import { broadHashOf, broadRouteOf, type BroadOpen } from './broadRoute';

const hasDom = typeof document !== 'undefined';
const { BroadPage } = (hasDom ? await import('./BroadPage') : {}) as typeof import('./BroadPage');
const { SidebarProvider } = (hasDom ? await import('../shell/sidebar') : {}) as typeof import('../shell/sidebar');
const { putList } = (hasDom ? await import('../data/queries/list') : {}) as typeof import('../data/queries/list');
const { resetMachineRoutes, setLinkedMachines } = (hasDom ? await import('../inboxUrl') : {}) as typeof import('../inboxUrl');
const { QueryClient, QueryClientProvider } = (hasDom ? await import('@tanstack/react-query') : {}) as typeof import('@tanstack/react-query');

const NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const sha = (digit: string) => digit.repeat(40);
const MINI = `ibx_${'0'.repeat(25)}1`;
const commit = (digit: string, minutes: number, subject = `Commit ${digit}`) => ({ kind: 'commit' as const, sha: sha(digit), subject, author: 'Ada', branch: 'main', at: ago(minutes), files: 1, additions: 4, deletions: 1 });
const repo = (id: string, over: Partial<InboxBroadRepo> = {}): InboxBroadRepo => ({ project_id: id, project_ids: [id], name: id.slice(4), branch: 'main', changes: [], partial: false, ...over });
const row = (thread_id: string, over: Partial<InboxListRow> = {}): InboxListRow =>
  ({ thread_id, project_id: 'prj_harbor', project: { id: 'prj_harbor', name: 'harbor' }, subject: thread_id, thread_name: thread_id, author: { kind: 'agent', host: 'claude-code', session: 'ses_1', name: null }, created_at: ago(60), last_at: ago(5), last_author: 'agent', message_count: 1, resolved_at: null, questions: { open: 0, picked: 0, stopped: false, holds_up: [], prompt: null }, section: 'quiet', ...over }) as InboxListRow;

describe('the groups', () => {
  test('a thread is with its repository whatever project of it it is in; the waiting first; the finished ones left out', () => {
    const answer: InboxBroadAnswer = { repos: [repo('prj_harbor', { project_ids: ['prj_harbor', 'prj_tree'], changes: [commit('a', 30)] })], unread: [] };
    const rows = [
      row('msg_old', { last_at: ago(90) }),
      row('msg_working', { run: 'working', project: { id: 'prj_tree', name: 'harbor-tree' } } as Partial<InboxListRow>),
      row('msg_waiting', { section: 'waiting', last_at: ago(200) }),
      row('msg_archived', { resolved_at: ago(1) }),
      row('msg_plain', { project: { id: 'prj_notes', name: 'notes' }, last_at: ago(1) }),
      row('msg_stale', { project: { id: 'prj_stale', name: 'stale' }, last_at: ago(60 * 24 * 30) }),
    ];
    const groups = broadGroups([{ machine: null, answer }], rows, () => null, NOW);
    expect(groups.map((group) => [group.name, group.threads.map(({ row: each, state }) => [each.thread_id, state])])).toEqual([
      ['notes', [['msg_plain', 'quiet']]],
      ['harbor', [['msg_waiting', 'waiting'], ['msg_working', 'working'], ['msg_old', 'quiet']]],
    ]);
  });
});

test('an open change is in the address and read back the same; what is no commit id is not one', () => {
  for (const open of [
    { project: 'prj_a', kind: 'commit', sha: sha('b') },
    { project: 'prj_a', kind: 'uncommitted', folder: null },
    { project: 'prj_a', kind: 'uncommitted', folder: '/code/a & b/tree' },
  ] satisfies BroadOpen[]) {
    expect(broadRouteOf(new URLSearchParams(broadHashOf(open)))).toEqual(open);
  }
  expect(broadHashOf(null)).toBe('broad');
  expect(broadRouteOf(new URLSearchParams('broad&project=prj_a&commit=HEAD'))).toBeNull();
});

const realFetch = globalThis.fetch;
let root: Root | null = null;
afterEach(() => {
  globalThis.fetch = realFetch;
  act(() => root?.unmount());
  root = null;
  if (!hasDom) return;
  document.body.innerHTML = '';
  resetMachineRoutes();
});

/** The page over `answers` (by machine, '' for this one; null: it fails); `asked`: every read it made. */
function mount({ answers, rows = [], open = null, phone = false }: { answers: Record<string, InboxBroadAnswer | null>; rows?: InboxListRow[]; open?: BroadOpen | null; phone?: boolean }) {
  const asked: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    const machine = /\/m\/(ibx_\w+)\//.exec(url)?.[1] ?? '';
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.includes('/broad/diff')) return json({ patch: '' });
    const answer = answers[machine];
    return answer ? json(answer) : json({ error: 'Away.' }, 500);
  }) as typeof fetch;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  putList(client, { sections: [{ id: 'quiet', label: 'Quiet', threads: rows }], machines: [], self: null } as never);
  const picked: BroadOpen[] = [];
  const opened: string[] = [];
  let backs = 0;
  const host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const draw = (at: BroadOpen | null) =>
    act(async () => {
      root!.render(
        <QueryClientProvider client={client}>
          <SidebarProvider>
            <BroadPage open={at} phone={phone} onPick={(change) => picked.push(change)} onBack={() => (backs += 1)} onOpenThread={(thread) => opened.push(thread)} />
          </SidebarProvider>
        </QueryClientProvider>,
      );
    });
  /** Until no read is on its way (TanStack Query tells the page a task after each, and a diff is asked once the list is in). */
  const settle = async () => {
    for (let idle = 0; idle < 3; idle = client.isFetching() ? 0 : idle + 1) await act(async () => await new Promise<void>((resolve) => setTimeout(resolve, 0)));
  };
  return {
    host,
    asked,
    picked,
    opened,
    backs: () => backs,
    draw,
    settle,
    start: async () => (await draw(open), await settle()),
    again: async (next: Record<string, InboxBroadAnswer | null>) => {
      Object.assign(answers, next);
      await act(async () => void (await client.refetchQueries({ queryKey: ['inbox-broad'] })));
      await settle();
    },
    diff: () => host.querySelector<HTMLElement>('[data-broad-diff]')?.dataset.broadDiff ?? null,
  };
}

test.skipIf(!hasDom)('opens on the newest change’s code, holds it when a newer one lands, and a click picks another', async () => {
  const page = mount({ answers: { '': { repos: [repo('prj_harbor', { changes: [commit('a', 10), commit('b', 20)] })], unread: [] } }, rows: [row('msg_1')] });
  await page.start();
  expect(page.diff()).toBe(sha('a'));
  expect(page.asked.filter((url) => url.includes('/broad/diff'))).toEqual([expect.stringContaining(`commit=${sha('a')}`)]);
  await page.again({ '': { repos: [repo('prj_harbor', { changes: [commit('c', 1), commit('a', 10), commit('b', 20)] })], unread: [] } });
  expect(page.host.querySelector(`[data-broad-change="${sha('c')}"]`)).not.toBeNull();
  expect(page.diff()).toBe(sha('a'));
  act(() => page.host.querySelector<HTMLElement>(`[data-broad-change="${sha('b')}"]`)!.click());
  expect(page.picked).toEqual([{ project: 'prj_harbor', kind: 'commit', sha: sha('b') }]);
  await page.draw(page.picked[0]!);
  await page.settle();
  expect(page.diff()).toBe(sha('b'));
  expect([...page.host.querySelectorAll<HTMLElement>('.ib-broad-row[aria-current]')].map((each) => each.dataset.broadChange)).toEqual([sha('b')]);
  act(() => page.host.querySelector<HTMLElement>('[data-broad-thread="msg_1"]')!.click());
  expect(page.opened).toEqual(['msg_1']);
});

test.skipIf(!hasDom)('a repository first for its thread does not take the opening diff from a newer change', async () => {
  const repos = [repo('prj_harbor', { changes: [commit('a', 120)] }), repo('prj_ledger', { changes: [commit('b', 30)] })];
  const page = mount({ answers: { '': { repos, unread: [] } }, rows: [row('msg_1', { last_at: ago(1) })] });
  await page.start();
  expect([...page.host.querySelectorAll<HTMLElement>('[data-broad-repo]')].map((each) => each.dataset.broadRepo)).toEqual(['prj_harbor', 'prj_ledger']);
  expect(page.diff()).toBe(sha('b'));
});

test.skipIf(!hasDom)('a linked machine’s repositories are on the page and their code is asked of it; one that fails is said', async () => {
  const link = (marks: string[]) => setLinkedMachines([{ id: MINI, name: 'Mini', marks, list_cursor: 1, state: 'online' }]);
  link(['broad-view']);
  const open: BroadOpen = { project: 'prj_ledger', kind: 'commit', sha: sha('d') };
  const page = mount({ answers: { '': { repos: [], unread: [{ project_id: 'prj_slow', name: 'slow' }] }, [MINI]: { repos: [repo('prj_ledger', { changes: [commit('d', 3)] })], unread: [] } }, open });
  await page.start();
  expect(page.asked.filter((url) => url.includes('/broad/diff'))).toEqual([expect.stringContaining(`/api/inbox/m/${MINI}/broad/diff?project=prj_ledger&commit=${sha('d')}`)]);
  expect(page.host.querySelector('[role="status"]')!.textContent).toContain('slow');
  act(() => root!.unmount());
  const away = mount({ answers: { '': { repos: [], unread: [] }, [MINI]: null } });
  await away.start();
  expect(away.host.querySelector('[role="status"]')).not.toBeNull();
  expect(away.host.textContent).not.toContain('Nothing changed');
});

test.skipIf(!hasDom)('on a phone: the list alone, then the diff over it with its way back', async () => {
  const answers = { '': { repos: [repo('prj_harbor', { changes: [commit('a', 10)] })], unread: [] } };
  const page = mount({ answers, phone: true });
  await page.start();
  expect(page.diff()).toBeNull();
  await page.draw({ project: 'prj_harbor', kind: 'commit', sha: sha('a') });
  await page.settle();
  expect(page.diff()).toBe(sha('a'));
  expect(page.host.querySelector('[data-broad-change]')).toBeNull();
  act(() => page.host.querySelector<HTMLElement>('[aria-label="Back to Broad View"]')!.click());
  expect(page.backs()).toBe(1);
});
