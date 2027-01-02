/**
 * A folder opened from Reviews' "On this computer" + (approval "reviews-open-any-branch-a"), beside the Reviews list (a
 * phone: in its place): its whole work, read now (`GET /api/inbox/reviews/local/diff?folder=`) and drawn read only by
 * the reader every review uses (`GuideReader`, its files). Nothing goes to any agent, and there is no button for one:
 * New review has no folder to review. A row's uncommitted changes or branch open the review page instead
 * (LocalReview.tsx). Titled with the branch in the folder (on none, its own name), its facts its own name (or
 * "detached at <commit>"), its commits not on main and "uncommitted"; with nothing beyond the default branch, its body
 * says "Same as main.". No new keyboard shortcuts.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { inboxLocalFolderName, inboxLocalSameAsBase, inboxLocalWorkLabel, inboxReviewPatchSize, type InboxLocalDiffAnswer } from '@plannotator/core/inbox-types';
import { formatCount, plural } from '@plannotator/core/inbox-format';
import { PatchFiles } from './PatchFiles';
import { Icon } from '../icons';
import { Tip } from '../components/Tip';
import { PullPaneBack } from './PullLaunchpad';
import { readLocalDiff } from './localWork';
import { usePhoneHeadFit } from '../headFit';
import { useInboxTypeKey } from '../inboxFont';
import type { LocalOpen } from './localRoute';

/** A phone's bar keeps the work's name at least this room (headFit.ts): `‹ Reviews` gives way to its chevron first. */
const NAME_FLOOR_PX = 120;

export interface LocalDiffPaneProps {
  open: LocalOpen;
  projectName: string | null;
  phone: boolean;
  stacked: boolean;
  onClose: () => void;
}

export function LocalDiffPane({ open, projectName, phone, stacked, onClose }: LocalDiffPaneProps) {
  const titleId = useId();
  const [read, setRead] = useState<{ diff: InboxLocalDiffAnswer | null; error: string | null }>({ diff: null, error: null });
  useEffect(() => {
    setRead({ diff: null, error: null });
    const controller = new AbortController();
    readLocalDiff(open.project, open.branch, controller.signal, open.folder ?? null).then(
      (diff) => setRead({ diff, error: null }),
      (cause: unknown) => {
        if (!controller.signal.aborted) setRead({ diff: null, error: cause instanceof Error ? cause.message : 'The diff could not be read.' });
      },
    );
    return () => controller.abort();
  }, [open.project, open.branch, open.folder]);
  const diff = read.diff;
  const label = diff ? inboxLocalWorkLabel(diff) : open.folder ? inboxLocalFolderName(open.folder) : (open.branch ?? 'Uncommitted changes');
  // Nothing beyond the default branch: its facts and "Same as main." in place of a diff.
  const same = !!diff && !diff.patch && inboxLocalSameAsBase(diff);
  const size = diff?.patch ? inboxReviewPatchSize(diff.patch) : null;
  // A phone's bar is the work's name: `‹ Reviews` gives it the room, and a long name wraps to a second line.
  const bar = useRef<HTMLDivElement>(null);
  usePhoneHeadFit(bar, phone, [stacked, label, useInboxTypeKey()].join('|'));
  return (
    <section className="ib-pane ib-prpane ib-local-pane" aria-labelledby={titleId} data-local-diff={diff?.kind ?? (open.folder ? 'folder' : open.branch ? 'branch' : 'uncommitted')}>
      <div ref={bar} className="ib-pr-bar ib-lp-bar">
        <PullPaneBack phone={phone} stacked={stacked} onClose={onClose} />
        <span className="ib-lp-id" data-fit-subject={NAME_FLOOR_PX}>
          <Icon name={open.folder ? 'folder' : open.branch ? 'gitBranch' : 'laptop'} size={15} />
          <h2 id={titleId} className="ib-local-title" dir="auto" title={phone ? label : undefined} data-local-title="">
            {label}
          </h2>
        </span>
        {!phone && !stacked && (
          <Tip content="Close">
            <button type="button" className="ib-iconbtn" onClick={onClose} aria-label="Close" data-local-close="">
              <Icon name="x" />
            </button>
          </Tip>
        )}
      </div>
      <div className="ib-pr-meta ib-local-meta" data-local-facts="">
        {projectName && <span dir="auto">{projectName}</span>}
        {/* A branch: its commits not on the default branch (Branch reviews' words), else what its diff is against. */}
        {diff?.kind === 'branch' && !same && <span data-local-ahead="">{typeof diff.ahead === 'number' && diff.ahead > 0 ? `${plural(diff.ahead, 'commit')} not on ${diff.base}` : `against ${diff.base}`}</span>}
        {/* A folder: its own name beside the branch in it, or the commit it is on; its commits not on main; its changes. */}
        {diff?.kind === 'folder' && <span dir="auto" data-local-folder="">{diff.branch ? inboxLocalFolderName(diff.folder ?? '') : `detached at ${diff.head ?? ''}`}</span>}
        {diff?.kind === 'folder' && typeof diff.ahead === 'number' && diff.ahead > 0 && <span data-local-ahead="">{`${plural(diff.ahead, 'commit')} not on ${diff.base}`}</span>}
        {diff?.kind === 'folder' && diff.uncommitted && <span>uncommitted</span>}
        {size && (
          <span>
            {plural(size.files, 'file')} <span className="ib-add">+{formatCount(size.additions)}</span> <span className="ib-del">−{formatCount(size.deletions)}</span>
          </span>
        )}
      </div>
      <div className="ib-local-body ib-gbody">
        {read.error && (
          <p className="ib-error" role="alert" data-local-error="">
            {read.error}
          </p>
        )}
        {!diff && !read.error && (
          <p className="ib-pr-empty" aria-busy="true">
            Reading the diff…
          </p>
        )}
        {diff && !diff.patch && (
          <p className="ib-pr-empty" data-local-same={same ? '' : undefined}>
            {same ? `Same as ${diff.base}.` : 'No changes.'}
          </p>
        )}
        {diff?.patch && (
          <PatchFiles patch={diff.patch} title={label} branch={diff.branch ?? null} gitRef={diff.kind === 'branch' ? `${diff.base}...${diff.branch}` : diff.kind === 'folder' ? (diff.base ?? 'HEAD') : 'HEAD'} />
        )}
      </div>
    </section>
  );
}
