/**
 * Harness feedback: a quick capture (⌘⇧; or the sidebar's button) that posts Good, Bad or Idea into the standing
 * "Harness feedback" thread of the harness's project (server inbox-harness-feedback.ts), with a link to the thread or
 * message that was open. Only where that project is on this computer (`settings.harness_feedback`).
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { InboxThread } from '@plannotator/core/inbox-types';
import { useShortcutScope } from '@plannotator/ui/shortcuts';
import { isCommentSubmitKey } from '@plannotator/ui/utils/commentSubmitKey';
import type { SettingsModel } from '../api';
import { writeRoute } from '../app/writeRoute';
import { pageHeading } from '../components/CodeReviewOffer';
import { Tip } from '../components/Tip';
import type { InboxToastModel } from '../components/Toast';
import { Modal } from '../components/Updates';
import { sendHarnessFeedback } from '../data/harnessFeedback';
import { Icon } from '../icons';
import { threadLink } from '../rowMenu';
import { inboxAppShortcuts } from '../shortcuts/app.shortcuts';
import { keyTarget } from '../shortcuts/guards';
import { useShortcutAria, withShortcut } from '../shortcuts/hint';
import { newUuid } from '../uuid';
import { onOpenHarnessFeedback } from './opener';
import { HARNESS_KINDS, harnessFeedbackKeyAllowed, harnessFeedbackWords, type HarnessKind, type HarnessLink } from './words';

const KEY = { scope: inboxAppShortcuts, action: 'harnessFeedback' } as const;
/** The exit's length (harnessFeedback.css). */
const LEAVE_MS = 130;

const NOTHING_TYPED = { kind: 'bad' as HarnessKind, text: '' };
/** What was typed and not sent, for the window's life: a close, even a stray press on the backdrop, loses nothing. */
let unsent = NOTHING_TYPED;
export function forgetUnsentHarnessFeedback() {
  unsent = NOTHING_TYPED;
}

export interface HarnessFeedbackHostProps {
  settings: Pick<SettingsModel, 'harness_feedback' | 'url' | 'via'> | null;
  phone: boolean;
  /** The route's page: the tour is a replay, so nothing is captured there. */
  page: string;
  /** The thread on screen, or null. */
  thread: Pick<InboxThread, 'thread_id' | 'subject'> | null;
  showToast: (toast: Omit<InboxToastModel, 'id'>, ms?: number) => void;
}

export function HarnessFeedbackHost({ settings, phone, page, thread, showToast }: HarnessFeedbackHostProps) {
  const on = settings?.harness_feedback === true && page !== 'tour';
  const [open, setOpen] = useState<{ link: HarnessLink | null } | null>(null);
  /** `from`: where the chord was pressed; on a message of the thread, the link is to that message. */
  const start = (from: Element | null) => {
    const messageId = from?.closest('[data-message-article]')?.getAttribute('data-message-article') ?? null;
    setOpen({
      link: thread && { of: messageId ? 'message' : 'thread', subject: thread.subject ?? '(no subject)', href: threadLink(thread.thread_id, settings, window.location.origin, messageId) },
    });
  };
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => (on ? onOpenHarnessFeedback(() => startRef.current(null)) : undefined), [on]);
  useShortcutScope({
    scope: inboxAppShortcuts,
    // Before a field or the canvas sees it.
    capture: true,
    handlers: { harnessFeedback: { when: (event) => on && harnessFeedbackKeyAllowed(event), handle: (event) => start(keyTarget(event)) } },
  });
  if (!open) return null;
  return (
    <HarnessFeedbackDialog
      phone={phone}
      link={open.link}
      onSend={async (words, key) => {
        const threadId = await sendHarnessFeedback(words, key);
        showToast({ icon: 'check', lead: 'Sent to Harness feedback', phoneLead: 'Sent', action: { label: 'Open', onPress: () => writeRoute({ page: 'inbox', project: null, thread: threadId }) } }, 5000);
      }}
      onClose={() => setOpen(null)}
    />
  );
}

function HarnessFeedbackDialog({ phone, link, onSend, onClose }: { phone: boolean; link: HarnessLink | null; onSend: (words: string, key: string) => Promise<void>; onClose: () => void }) {
  const uid = useId();
  const [kind, setKind] = useState(unsent.kind);
  const [text, setText] = useState(unsent.text);
  const [linked, setLinked] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  /** One key per wording: a Send pressed again after a lost answer writes once, and edited words are a new message. */
  const attempt = useRef({ words: '', key: '' });
  useEffect(() => {
    // Kept words go on from their end.
    box.current?.setSelectionRange(box.current.value.length, box.current.value.length);
  }, []);
  useEffect(() => {
    unsent = { kind, text };
  }, [kind, text]);
  useEffect(() => {
    if (!leaving) return;
    const gone = setTimeout(onClose, LEAVE_MS);
    return () => clearTimeout(gone);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as it starts to leave
  }, [leaving]);

  const send = async () => {
    if (sending || leaving || !text.trim()) return;
    const words = harnessFeedbackWords(kind, text, linked ? link : null);
    if (attempt.current.words !== words) attempt.current = { words, key: newUuid() };
    setError(null);
    setSending(true);
    try {
      await onSend(words, attempt.current.key);
      setText('');
      setLeaving(true);
    } catch (cause) {
      setSending(false);
      setError(cause instanceof Error && cause.message ? cause.message : 'Not sent. Try again.');
      box.current?.focus();
    }
  };

  return (
    <Modal
      labelledBy={`${uid}-t`}
      testId="harness-feedback"
      initialFocus="[data-harness-text]"
      fallbackFocus={pageHeading}
      onClose={() => (sending ? undefined : setLeaving(true))}
      ownKeys
      className={`ib-fbk ib-hfb${phone ? ' ib-fbk-phone' : ''}${leaving ? ' ib-hfb-leaving' : ''}`}
    >
      <div className="ib-dlg-head">
        <h2 id={`${uid}-t`}>Harness feedback</h2>
        <button type="button" className="ib-btn ib-ghost ib-icon" aria-label="Close" onClick={() => setLeaving(true)} disabled={sending}>
          <Icon name="x" />
        </button>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <div className="ib-seg ib-hfb-kinds" role="radiogroup" aria-label="Kind" data-kind={kind}>
          <span className="ib-hfb-pill" aria-hidden="true" />
          {HARNESS_KINDS.map((choice) => (
            <label key={choice.value} className="ib-seg-o" data-on={kind === choice.value ? '' : undefined}>
              <input type="radio" name={`${uid}-kind`} value={choice.value} checked={kind === choice.value} disabled={sending} onChange={() => setKind(choice.value)} />
              {choice.label}
            </label>
          ))}
        </div>
        <div className="ib-bfield">
          <textarea
            ref={box}
            className="ib-fbk-msg"
            rows={4}
            value={text}
            aria-label="Feedback"
            placeholder={HARNESS_KINDS.find((choice) => choice.value === kind)!.ask}
            aria-invalid={error ? true : undefined}
            aria-errormessage={error ? `${uid}-err` : undefined}
            readOnly={sending}
            data-harness-text=""
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
            onKeyDown={(event) => {
              if (!isCommentSubmitKey(event, false)) return;
              event.preventDefault();
              void send();
            }}
          />
        </div>
        {error && (
          <p className="ib-callout ib-err ib-fbk-err" id={`${uid}-err`} role="alert">
            <Icon name="warn" />
            <span>{error}</span>
          </p>
        )}
        <div className="ib-acts-row ib-hfb-acts">
          {link && (
            <label className="ib-left ib-hfb-link" title={link.subject}>
              <input type="checkbox" checked={linked} disabled={sending} onChange={(event) => setLinked(event.target.checked)} />
              <span className="ib-hfb-link-t">
                Link {link.of}: {link.subject}
              </span>
            </label>
          )}
          <button type="submit" className="ib-btn ib-pri" disabled={!text.trim()} aria-disabled={sending || undefined} data-harness-send="">
            {sending ? 'Sending…' : 'Send'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** The sidebar's foot bar button, beside Usage. */
export function HarnessFeedbackButton({ onOpen }: { onOpen: () => void }) {
  const keys = useShortcutAria(KEY);
  return (
    <Tip content={withShortcut('Harness feedback', KEY)}>
      <button type="button" className="ib-hfb-tg" aria-label="Harness feedback" aria-haspopup="dialog" aria-keyshortcuts={keys} data-harness-open="" onClick={onOpen}>
        <Icon name="comment" />
      </button>
    </Tip>
  );
}
