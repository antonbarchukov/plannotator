/** A diff's files, read only, drawn by the reader every review uses: Reviews' "On this computer" and Broad View. */
import { useMemo } from 'react';
import { buildGuideSnapshot } from '@plannotator/core/guide-format';
import { GuideReaderPart, ReaderPart } from '../lazyParts';

const GuideReader = GuideReaderPart.Part;
const NO_TICKS: boolean[] = [];
const keepTicks = () => {};

/** `gitRef`: what the diff is of, in git's words. */
export function PatchFiles({ patch, title, gitRef, branch }: { patch: string; title: string; gitRef: string; branch: string | null }) {
  const snapshot = useMemo(
    () =>
      buildGuideSnapshot({
        guide: { title, intent: '', sections: [] },
        reviewed: [],
        review: { rawPatch: patch, gitRef, source: { kind: 'local', ...(branch ? { branch } : {}) } },
        exportedAt: new Date(0).toISOString(),
      }),
    [patch, title, gitRef, branch],
  );
  return (
    <ReaderPart diff={patch}>
      <GuideReader bare snapshot={snapshot} reviewed={NO_TICKS} onReviewedChange={keepTicks} chapterTicks={false} mode="files" />
    </ReaderPart>
  );
}
