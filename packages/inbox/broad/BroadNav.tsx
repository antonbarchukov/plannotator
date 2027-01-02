/** The sidebar's Broad View row, and the page's own chunk: fetched once the window is idle while the row shows. */
import { useEffect, type ComponentProps } from 'react';
import { whenIdle } from '../fileStage';
import { Icon } from '../icons';
import { lazyPart } from '../lazyParts';
import { inboxAppShortcuts } from '../shortcuts/app.shortcuts';
import { ShortcutHint, useShortcutAria } from '../shortcuts/hint';
import type { BroadPage } from './BroadPage';

export const BroadPart = lazyPart<ComponentProps<typeof BroadPage>>(() => import('./BroadPage').then((mod) => ({ default: mod.BroadPage })));

export function BroadNav({ on, onClick }: { on: boolean; onClick: () => void }) {
  useEffect(() => (BroadPart.isLoaded() ? undefined : whenIdle(() => void BroadPart.preload().catch(() => {}))), []);
  const keys = useShortcutAria({ scope: inboxAppShortcuts, action: 'goBroad' });
  return (
    <button type="button" className={`ib-nav${on ? ' ib-on' : ''}`} onClick={onClick} aria-current={on ? 'page' : undefined} aria-keyshortcuts={keys} data-broad-nav="">
      <Icon name="layers" />
      Broad View
      <ShortcutHint scope={inboxAppShortcuts} action="goBroad" className="ib-kbd ib-sp-hint" />
    </button>
  );
}
