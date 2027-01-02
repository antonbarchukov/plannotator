/**
 * Harness feedback's quick capture, the server's answers stubbed. What regresses if this fails: the chord dead in a
 * text field or opening over another dialog; Escape reaching the page (it would close the thread behind); typed words
 * lost to a close or a failed Send; a retry sending twice; words sent anywhere but the standing thread; the open
 * thread's link missing, or sent after it was unticked.
 *
 * DOM-gated: runs under DOM_TESTS=1 (happy-dom), from tests/dom-test-list.txt.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { expectFocusOn } from '../../../tests/helpers/focus';
import type * as Capture from './HarnessFeedback';
import { openHarnessFeedback } from './opener';
import { harnessFeedbackWords } from './words';

const hasDom = typeof document !== 'undefined';
// Not a static import: the components read `window` as they load, and the file also loads without a DOM.
const { HarnessFeedbackHost, forgetUnsentHarnessFeedback } = (hasDom ? await import('./HarnessFeedback') : {}) as typeof Capture;

test('the words: kind first, then the link, and a subject cannot break out of its link', () => {
  expect(harnessFeedbackWords('idea', '  Cache it \n', null)).toBe('**Idea**\n\nCache it');
  expect(harnessFeedbackWords('bad', 'Slow', { of: 'thread', subject: 'Fix [x](y)\n`now`', href: 'http://h/#t' })).toBe('**Bad** · [Fix \\[x\\](y) \\`now\\`](http://h/#t)\n\nSlow');
});

describe.skipIf(!hasDom)('the capture', () => {
  const realFetch = globalThis.fetch;
  let root: Root | null = null;
  let sent: { url: string; body: { words?: string; idempotency_key?: string } }[] = [];
  let failReply = false;
  let toasts: string[] = [];

  beforeEach(() => {
    sent = [];
    toasts = [];
    failReply = false;
    forgetUnsentHarnessFeedback();
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      sent.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
      if (url.endsWith('/harness-feedback')) return Response.json({ message_id: 'msg_standing', thread_id: 'msg_standing' });
      return failReply ? Response.json({ error: 'The Inbox stopped' }, { status: 500 }) : Response.json({ reply: null, questions: [], replayed: false });
    }) as typeof fetch;
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = '';
    globalThis.fetch = realFetch;
  });

  function mount(options: { on?: boolean; page?: string; thread?: boolean; subject?: null } = {}) {
    const host = document.createElement('div');
    host.className = 'pn-inbox';
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root!.render(
        <>
          <article data-message-article="msg_7">
            <input data-field="" />
          </article>
          <HarnessFeedbackHost
            settings={{ url: 'http://localhost:4000', via: 'local', ...(options.on === false ? {} : { harness_feedback: true }) }}
            phone={false}
            page={options.page ?? 'inbox'}
            thread={options.thread === false ? null : { thread_id: 'msg_1', subject: options.subject === null ? null : 'Retry budget' }}
            showToast={(toast) => toasts.push(toast.lead)}
          />
        </>,
      ),
    );
  }
  const q = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel);
  const dialog = () => q('[data-dialog="harness-feedback"]');
  const box = () => q<HTMLTextAreaElement>('[data-harness-text]')!;
  const press = (el: Element, init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, ...init });
    act(() => void el.dispatchEvent(event));
    return event;
  };
  // Both modifiers' spellings of the chord are in shortcuts.test.ts.
  const chord = (el: Element = document.body) => press(el, { key: ':', code: 'Semicolon', shiftKey: true, ctrlKey: true, metaKey: false });
  const wait = (ms: number) => act(() => Bun.sleep(ms));
  const type = (text: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box(), text);
      box().dispatchEvent(new Event('input', { bubbles: true }));
    });
  const send = async () => {
    act(() => q('[data-harness-send]')!.click());
    await wait(0);
  };
  const replies = () => sent.filter((call) => call.url.endsWith('/messages/msg_standing/reply'));

  test('the chord opens it from a text field, ready to type; Escape closes it alone and focus goes back', async () => {
    mount();
    const field = q<HTMLInputElement>('[data-field]')!;
    field.focus();
    expect(chord(field).defaultPrevented).toBe(true);
    expectFocusOn(box());
    let reachedPage = 0;
    const onPage = (event: KeyboardEvent) => {
      if (event.key === 'Escape') reachedPage++;
    };
    document.addEventListener('keydown', onPage);
    try {
      press(box(), { key: 'Escape' });
      await wait(200);
    } finally {
      document.removeEventListener('keydown', onPage);
    }
    expect(dialog()).toBeNull();
    expect(reachedPage).toBe(0);
    expectFocusOn(field);
  });

  test('the chord stands down under another dialog, on the tour and where the project is not here', () => {
    mount();
    const other = document.createElement('dialog');
    other.setAttribute('open', '');
    document.body.append(other);
    chord();
    expect(dialog()).toBeNull();
    other.remove();
    for (const options of [{ page: 'tour' }, { on: false }]) {
      act(() => root?.unmount());
      mount(options);
      chord();
      act(() => openHarnessFeedback());
      expect(dialog()).toBeNull();
    }
  });

  test('Send writes the kind, the words and the open thread’s link as a reply in the standing thread, then closes', async () => {
    mount();
    act(() => openHarnessFeedback());
    act(() => q<HTMLInputElement>('input[value="good"]')!.click());
    type('Fast diff');
    await send();
    expect(sent.map((call) => new URL(call.url, 'http://h').pathname.split('/').slice(-2).join('/'))).toEqual(['inbox/harness-feedback', 'msg_standing/reply']);
    const { words } = replies()[0]!.body;
    expect(words).toStartWith('**Good** · [Retry budget](http');
    expect(words).toContain('msg_1');
    expect(words).toEndWith(')\n\nFast diff');
    expect(toasts).toEqual(['Sent to Harness feedback']);
    await wait(200);
    expect(dialog()).toBeNull();
    // Sent words are not offered again.
    act(() => openHarnessFeedback());
    expect(box().value).toBe('');
  });

  test('a thread with no subject is still linked', async () => {
    mount({ subject: null });
    chord();
    type('Nameless');
    await send();
    expect(replies()[0]!.body.words).toContain('[(no subject)](http');
  });

  test('from a message the link is to that message; unticked, or with no thread open, no link is sent', async () => {
    mount();
    chord(q('[data-field]')!);
    type('Here');
    await send();
    expect(replies()[0]!.body.words).toContain('msg_7');
    await wait(200);

    chord();
    act(() => q<HTMLInputElement>('input[type="checkbox"]')!.click());
    type('No link');
    await send();
    expect(replies()[1]!.body.words).toEndWith('**\n\nNo link');
    await wait(200);

    act(() => root?.unmount());
    mount({ thread: false });
    chord();
    expect(q('input[type="checkbox"]')).toBeNull();
  });

  test('a failed Send keeps the words and retries under the same key; edited words are a new message', async () => {
    mount();
    chord();
    type('It asked twice');
    failReply = true;
    await send();
    expect(q('[role="alert"]')?.textContent).toContain('The Inbox stopped');
    expect(box().value).toBe('It asked twice');
    await send();
    type('It asked three times');
    failReply = false;
    await send();
    const keys = replies().map((call) => call.body.idempotency_key);
    expect(keys).toHaveLength(3);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  test('closed with words unsent: they are there next time; nothing typed cannot be sent', async () => {
    mount();
    chord();
    expect(q<HTMLButtonElement>('[data-harness-send]')!.disabled).toBe(true);
    type('Half a thought');
    press(box(), { key: 'Escape' });
    await wait(200);
    expect(sent).toHaveLength(0);
    chord();
    expect(box().value).toBe('Half a thought');
  });
});
