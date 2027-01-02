/**
 * Broad View: everything changed across the person's repositories on one page, the code first. Beside each other: the
 * repositories, newest first, each with its uncommitted changes, recent commits and open threads; and the diff of the
 * change picked, the newest one until the person picks. On a phone the diff is a screen over the list.
 *
 * It draws from the list and the agents the window already holds, and reads only what git has (broadRead.ts). Nothing
 * here goes to an agent.
 */
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { formatCount, plural } from '@plannotator/core/inbox-format';
import { inboxBroadKey, inboxLocalFolderName, type InboxBroadChange } from '@plannotator/core/inbox-types';
import { FoldChev } from '@plannotator/ui/components/inbox-thread/FoldChev';
import { useInboxAgents } from '../agentsList';
import { agentFinder } from '../agentsView/model';
import { titleOf } from '../components/rowParts';
import { useListModel } from '../data/queries/list';
import { gridRows } from '../grid/gridInput';
import { HostMark, Icon } from '../icons';
import { ProjectMark } from '../letterMarks';
import { machinesModel } from '../machines';
import { PatchFiles } from '../pulls/PatchFiles';
import { relativeTime, relativeWords, useRelativeClock } from '../relativeTime';
import { useSessionLabels } from '../sessionLabels';
import { PhoneSidebarTrigger } from '../shell/sidebar';
import { PullsMarkIcon } from '../threadPulls/ThreadPulls';
import { broadGroups, type BroadGroup, type BroadThread } from './broadModel';
import { useBroadDiff, useBroadSources } from './broadRead';
import type { BroadOpen } from './broadRoute';

/** Lines drawn for a repository before "N more". */
const CHANGES_SHOWN = 6;
const THREADS_SHOWN = 4;

const openOf = (group: BroadGroup, change: InboxBroadChange): BroadOpen =>
  change.kind === 'commit' ? { project: group.project, kind: 'commit', sha: change.sha } : { project: group.project, kind: 'uncommitted', folder: change.folder };
const idOf = (open: BroadOpen) => `${open.project}:${inboxBroadKey(open)}`;
const wordsOf = (change: InboxBroadChange) => (change.kind === 'commit' ? change.subject || change.sha.slice(0, 7) : 'Uncommitted changes');
/** Where a change is: its branch, else the worktree's folder. */
const placeOf = (change: InboxBroadChange) => change.branch ?? (change.kind === 'uncommitted' && change.folder ? inboxLocalFolderName(change.folder) : null);

function Lines({ change }: { change: InboxBroadChange }) {
  return (
    <span className="ib-broad-lines">
      {change.additions > 0 && <span className="ib-add">+{formatCount(change.additions)}</span>}
      {change.deletions > 0 && <span className="ib-del">−{formatCount(change.deletions)}</span>}
      {change.additions + change.deletions === 0 && plural(change.files, 'file')}
    </span>
  );
}

function ChangeRow({ change, place, on, late, now, onClick }: { change: InboxBroadChange; place: string | null; on: boolean; late: boolean; now: number; onClick: () => void }) {
  return (
    <button type="button" className="ib-broad-row" aria-current={on || undefined} data-late={late ? '' : undefined} data-broad-change={inboxBroadKey(change)} onClick={onClick}>
      <span className="ib-broad-sha">{change.kind === 'commit' ? change.sha.slice(0, 7) : <Icon name="pen" size={14} />}</span>
      <span className="ib-broad-t" dir="auto">
        {wordsOf(change)}
      </span>
      {place && (
        <span className="ib-broad-place" dir="auto">
          {place}
        </span>
      )}
      <Lines change={change} />
      <time dateTime={change.at} aria-label={relativeWords(change.at, now)}>
        {relativeTime(change.at, now)}
      </time>
    </button>
  );
}

function ThreadRow({ thread, late, now, onClick }: { thread: BroadThread; late: boolean; now: number; onClick: () => void }) {
  const { row, agent, state, at } = thread;
  return (
    <button type="button" className="ib-broad-row" data-late={late ? '' : undefined} data-broad-thread={row.thread_id} onClick={onClick}>
      <span className="ib-broad-sha">
        <HostMark host={agent?.host ?? null} agent={agent?.id} />
      </span>
      <span className="ib-broad-t" dir="auto">
        {titleOf(row)}
      </span>
      {row.pulls && <PullsMarkIcon summary={row.pulls} size={14} />}
      {state !== 'quiet' && <span className="ib-broad-state" data-state={state}>{state === 'waiting' ? 'Needs you' : 'Working'}</span>}
      <time dateTime={at} aria-label={relativeWords(at, now)}>
        {relativeTime(at, now)}
      </time>
    </button>
  );
}

/** A list's first lines, and the rest behind "N more". */
function Capped<T>({ of, cap, children }: { of: readonly T[]; cap: number; children: (each: T, late: boolean) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  const cut = all || of.length <= cap + 1 ? of.length : cap;
  return (
    <>
      {of.slice(0, cut).map((each, i) => children(each, i >= cap && all))}
      {cut < of.length && (
        <button type="button" className="ib-broad-more" data-fold-row="" onClick={() => setAll(true)}>
          {of.length - cut} more <FoldChev />
        </button>
      )}
    </>
  );
}

function BroadDiff({ open, change, machine, name, phone, onBack }: { open: BroadOpen; change: InboxBroadChange | null; machine: string | null; name: string | null; phone: boolean; onBack: () => void }) {
  const titleId = useId();
  const { data, error } = useBroadDiff(open, machine, change?.kind === 'uncommitted' ? `${change.at}:${change.files}:${change.additions}:${change.deletions}` : '');
  const title = change ? wordsOf(change) : open.kind === 'commit' ? open.sha.slice(0, 7) : 'Uncommitted changes';
  const place = change && placeOf(change);
  return (
    <section className="ib-broad-pane" aria-labelledby={titleId} data-broad-diff={inboxBroadKey(open)}>
      <header className="ib-broad-bar">
        {phone && (
          <button type="button" className="ib-iconbtn" onClick={onBack} aria-label="Back to Broad View">
            <Icon name="back" />
          </button>
        )}
        <h2 id={titleId} dir="auto">
          {title}
        </h2>
        <span className="ib-broad-facts">
          {name && <span dir="auto">{name}</span>}
          {place && <span dir="auto">{place}</span>}
          {open.kind === 'commit' && change && <code>{open.sha.slice(0, 7)}</code>}
          {change && <Lines change={change} />}
        </span>
      </header>
      <div className="ib-local-body ib-gbody ib-broad-code">
        {error && !data && (
          <p className="ib-error" role="alert">
            {error instanceof Error ? error.message : 'The diff could not be read.'}
          </p>
        )}
        {!data && !error && <p className="ib-pr-empty" aria-busy="true">Reading the diff…</p>}
        {data && !data.patch && <p className="ib-pr-empty">No changes.</p>}
        {data?.patch && <PatchFiles patch={data.patch} title={title} gitRef={open.kind === 'commit' ? open.sha : 'HEAD'} branch={change?.branch ?? null} />}
      </div>
    </section>
  );
}

export function BroadPage({ open, phone, onPick, onBack, onOpenThread }: { open: BroadOpen | null; phone: boolean; onPick: (open: BroadOpen) => void; onBack: () => void; onOpenThread: (thread: string) => void }) {
  const sources = useBroadSources();
  const model = useListModel(useQueryClient());
  const agents = useInboxAgents();
  const labels = useSessionLabels();
  const now = useRelativeClock(true);
  const sections = model?.sections ?? null;
  const machines = useMemo(() => machinesModel(model?.machines), [model?.machines]);
  const rows = useMemo(() => (sections ? gridRows(sections) : []), [sections]);
  const agentOf = useMemo(() => agentFinder({ sections: sections ?? [], groups: agents, machines, labels }), [sections, agents, machines, labels]);
  const reads = sources.flatMap(({ machine, answer }) => (answer ? [{ machine, answer }] : []));
  const groups = broadGroups(reads, rows, agentOf, now);
  const waiting = sources.some((source) => !source.answer && !source.failed);
  const machineName = (id: string | null) => (id ? (machines.names.get(id) ?? 'A linked computer') : null);

  const find = (at: BroadOpen | null) => {
    if (!at) return null;
    const group = groups.find((each) => each.project === at.project);
    const change = group?.changes.find((each) => inboxBroadKey(each) === inboxBroadKey(at));
    return group ? { group, change: change ?? null } : null;
  };
  // Beside the list a diff always shows: the newest change, held while it is there, so a newer one never takes its place.
  const first = useRef<BroadOpen | null>(null);
  if (!find(first.current)?.change) {
    // Of the lines drawn: a repository can be first for its thread alone, and its changes older than the next one's.
    let newest: { group: BroadGroup; change: InboxBroadChange } | null = null;
    for (const group of groups) for (const change of group.changes.slice(0, CHANGES_SHOWN)) if (!newest || change.at > newest.change.at) newest = { group, change };
    first.current = newest && openOf(newest.group, newest.change);
  }
  const shown = open ?? (phone ? null : first.current);
  const found = find(shown);
  const shownId = shown && idOf(shown);

  const pill = useRef<HTMLSpanElement>(null);
  // One selection travels between the rows (broad.css); placed where the row is after each draw, and not animated in.
  useLayoutEffect(() => {
    const at = pill.current;
    const row = at?.parentElement?.querySelector<HTMLElement>('.ib-broad-row[aria-current]');
    if (!at) return;
    if (!row) return void at.removeAttribute('data-on');
    at.style.transform = `translateY(${row.offsetTop}px)`;
    at.style.height = `${row.offsetHeight}px`;
    if (at.hasAttribute('data-on')) return;
    void at.offsetHeight;
    at.setAttribute('data-on', '');
  });

  const problems = [
    ...sources.filter((source) => source.failed && !source.answer).map((source) => machineName(source.machine) ?? 'this computer'),
    ...reads.flatMap(({ answer }) => answer.unread.map((project) => project.name)),
  ];
  const diff = shown && (found || !waiting) && (
    <BroadDiff key={shownId} open={shown} change={found?.change ?? null} machine={found?.group.machine ?? null} name={found?.group.name ?? null} phone={phone} onBack={onBack} />
  );
  if (phone && shown) return <section className="ib-dpage ib-broad" data-broad-page="" data-phone="">{diff}</section>;
  return (
    <section className="ib-dpage ib-broad" aria-label="Broad View" aria-busy={waiting || undefined} data-broad-page="" data-phone={phone ? '' : undefined}>
      <div className="ib-broad-list">
        <div className="ib-dh ib-broad-h">
          <PhoneSidebarTrigger />
          <h1 tabIndex={-1}>Broad View</h1>
        </div>
        {problems.length > 0 && <p className="ib-broad-note" role="status">{`Couldn’t read ${problems.join(', ')}`}</p>}
        <div className="ib-broad-groups">
          <span ref={pill} className="ib-broad-pill" aria-hidden="true" />
          {groups.map((group) => (
            <section key={group.project} aria-label={group.name} data-broad-repo={group.project}>
              <h2 className="ib-broad-repo">
                <ProjectMark projectId={group.project} name={group.name} size={16} />
                <span dir="auto">{group.name}</span>
                {group.branch && <span className="ib-broad-on" dir="auto">{group.branch}</span>}
                {group.machine && <span className="ib-broad-on" dir="auto">{machineName(group.machine)}</span>}
                {group.partial && <span className="ib-broad-on">Partly read</span>}
              </h2>
              <Capped of={group.changes} cap={CHANGES_SHOWN}>
                {(change, late) => {
                  const at = openOf(group, change);
                  const place = placeOf(change);
                  return <ChangeRow key={idOf(at)} change={change} place={place === group.branch ? null : place} on={idOf(at) === shownId} late={late} now={now} onClick={() => onPick(at)} />;
                }}
              </Capped>
              <Capped of={group.threads} cap={THREADS_SHOWN}>
                {(thread, late) => <ThreadRow key={thread.row.thread_id} thread={thread} late={late} now={now} onClick={() => onOpenThread(thread.row.thread_id)} />}
              </Capped>
            </section>
          ))}
        </div>
        {!waiting && groups.length === 0 && problems.length === 0 && <p className="ib-broad-note">Nothing changed in the last two weeks.</p>}
      </div>
      {!phone && (diff || <div className="ib-broad-pane" />)}
    </section>
  );
}
