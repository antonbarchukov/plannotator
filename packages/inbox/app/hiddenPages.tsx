/**
 * The pages behind a switch, Grid (grid/GridPage.tsx) and Spaces (spaces/SpacesRoute.tsx): their switches and the page
 * the window draws for their route. Each sends its address to the Inbox while its switch is off. And Broad View
 * (broad/BroadPage.tsx), which has no switch.
 */
import { useEffect, type ComponentProps } from 'react';
import type { SettingsModel } from '../api';
import { PanePart, usePartReady } from '../lazyParts';
import { GridPart } from '../grid/gridPart';
import { BroadPart } from '../broad/BroadNav';
import { closeTo } from './focus';
import { writeRoute } from './writeRoute';
import { SpacesRoute } from '../spaces/SpacesRoute';
import { spacesOnOf } from '../spaces/spacesOn';
import { onSpacesPath } from '../spaces/spacesPath';
import type { Route } from './route';
export { useGridOn } from '../grid/gridOn';

/**
 * Spaces' switch, and before the settings are read, the address: the Inbox serves `/spaces…` only while the switch is
 * on, so a first visit there draws its sidebar row and fetches its chunk from the first frame (no row pushed in later).
 */
export const spacesShown = (settings: SettingsModel | null): boolean => spacesOnOf(settings) || (settings === null && onSpacesPath());

type GridProps = ComponentProps<typeof GridPart.Part>;

/** Grid's page (grid/GridPage.tsx, its own chunk): until its switch is read and its chunk is in, its frame holds the place. */
export function GridRoute({ on, settingsKnown, phone, outbox, bulk, onOpen }: { on: boolean; settingsKnown: boolean; phone: boolean; outbox?: GridProps['outbox']; bulk?: GridProps['bulk']; onOpen: (thread: string) => void }) {
  const ready = usePartReady(GridPart, on);
  useEffect(() => {
    if (settingsKnown && !on) writeRoute({ page: 'inbox', project: null, thread: null }, { replace: true });
  }, [settingsKnown, on]);
  if (!on || !ready) return <section className="ib-dpage" aria-busy={!settingsKnown || !ready || undefined} data-grid-waiting="" />;
  return (
    <PanePart onFailed={GridPart.retry} load={GridPart.preload}>
      <GridPart.Part phone={phone} outbox={outbox} bulk={bulk} onOpen={onOpen} />
    </PanePart>
  );
}

/** Broad View's page (its own chunk). On a phone a change's diff is a screen over the list; elsewhere it is beside it. */
function BroadRoute({ open, phone, go, onOpenThread }: { open: Route['broad']; phone: boolean; go: (to: Route) => void; onOpenThread: (thread: string) => void }) {
  if (!usePartReady(BroadPart, true)) return <section className="ib-dpage" aria-busy="true" />;
  return (
    <PanePart onFailed={BroadPart.retry} load={BroadPart.preload}>
      <BroadPart.Part
        open={open ?? null}
        phone={phone}
        onPick={(broad) => (phone ? go({ page: 'broad', project: null, thread: null, broad }) : writeRoute({ page: 'broad', project: null, thread: null, broad }, { replace: true }))}
        onBack={() => closeTo({ page: 'broad', project: null, thread: null })}
        onOpenThread={onOpenThread}
      />
    </PanePart>
  );
}

export function HiddenPage({ route, settings, gridOn, phone, outbox, bulk, go }: { route: Route; settings: SettingsModel | null; gridOn: boolean; phone: boolean; outbox?: GridProps['outbox']; bulk?: GridProps['bulk']; go: (to: Route) => void }) {
  const openThread = (thread: string) => go({ page: 'inbox', project: null, thread });
  if (route.page === 'grid') return <GridRoute on={gridOn} settingsKnown={settings !== null} phone={phone} outbox={outbox} bulk={bulk} onOpen={openThread} />;
  if (route.page === 'broad') return <BroadRoute open={route.broad} phone={phone} go={go} onOpenThread={openThread} />;
  return <SpacesRoute on={spacesShown(settings)} settingsKnown={settings !== null} id={route.space ?? null} onOpen={(space) => go({ page: 'spaces', project: null, thread: null, space })} onOpenThread={openThread} />;
}
