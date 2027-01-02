/** Quick capture's pure parts: the kinds, the message a Send writes, and when its chord stands down. */
import { isComposingKey, isRepeatKey, keyTarget, modalOpen } from '../shortcuts/guards';

export const HARNESS_KINDS = [
  { value: 'good', label: 'Good', ask: 'What worked?' },
  { value: 'bad', label: 'Bad', ask: 'What went wrong?' },
  { value: 'idea', label: 'Idea', ask: 'What would help?' },
] as const;
export type HarnessKind = (typeof HARNESS_KINDS)[number]['value'];

/** What was open when the capture opened. */
export interface HarnessLink {
  of: 'thread' | 'message';
  subject: string;
  href: string;
}

const linkText = (text: string) => text.replace(/\s+/g, ' ').replace(/[\\`*_[\]<]/g, '\\$&');

/** The link leads, so a code fence left open in the person's words cannot swallow it. */
export function harnessFeedbackWords(kind: HarnessKind, text: string, link: HarnessLink | null): string {
  const label = HARNESS_KINDS.find((choice) => choice.value === kind)!.label;
  return `**${label}**${link ? ` · [${linkText(link.subject)}](${link.href})` : ''}\n\n${text.trim()}`;
}

/** A chord eats no typing, so it acts from a field too; an open dialog or menu keeps its keys, as for ⌘K. */
export function harnessFeedbackKeyAllowed(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || isRepeatKey(event) || isComposingKey(event)) return false;
  return !keyTarget(event)?.closest('[role="menu"], [role="listbox"]') && !modalOpen();
}
