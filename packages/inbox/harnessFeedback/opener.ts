/** The sidebar's button opens the capture App's host draws (HarnessFeedback.tsx). */
const listeners = new Set<() => void>();

export function openHarnessFeedback(): void {
  for (const listener of listeners) listener();
}

export function onOpenHarnessFeedback(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
