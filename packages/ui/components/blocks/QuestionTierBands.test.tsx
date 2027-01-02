/**
 * Ranked choices drawn as tier bands.
 *
 * What regresses if this fails: a band is out of order or a choice lands in
 * the wrong one; a banded row stops picking, or picks another choice; the
 * answer carries the tier; the unranked choices, the recommended row or
 * "Other…" end up inside or above the bands; the tier letter can be
 * annotated; or a question with no tiers gains a node.
 *
 * DOM-gated (DOM_TESTS=1).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { indexQuestionBlocks, type QuestionAnswer } from '@plannotator/core/question-block';
import { parseMarkdownToBlocks } from '../../utils/parser';
import { QuestionBlock } from './QuestionBlock';

const hasDom = typeof document !== 'undefined';

const doc = (kind: string, choices: string[], after: string[] = []) =>
  [`:::${kind}`, 'Which picks should we land?', '', ...choices, '', ...after, ':::'].join('\n');
const MIXED = ['- [ ] [B] FreeHand', '- [ ] Unranked', '- [ ] [S] Trimpath — faster', '- [ ] [A] Schemas', '- [ ] [S] Short TTL'];

let root: Root | null = null;
let host: HTMLElement | null = null;
let last: QuestionAnswer | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  last = null;
});

function Card({ source, readOnly }: { source: string; readOnly?: boolean }) {
  const indexed = indexQuestionBlocks(parseMarkdownToBlocks(source), { contractLines: true })[0]!;
  const [answer, setAnswer] = useState<QuestionAnswer | undefined>();
  const onAnswer = (_id: string, next: QuestionAnswer | null) => {
    last = next;
    setAnswer(next ?? undefined);
  };
  return <QuestionBlock blockId="b1" indexed={indexed} total={1} answer={answer} onAnswer={readOnly ? undefined : onAnswer} />;
}

function mount(source: string, readOnly = false): HTMLElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host!);
    root.render(<Card source={source} readOnly={readOnly} />);
  });
  return host;
}

const words = (el: Element) => el.querySelector('[data-question-part="choice"] > span')!.textContent;
const bands = (el: HTMLElement) =>
  [...el.querySelectorAll('[data-question-tier]')].map((band) => [
    band.getAttribute('data-question-tier'),
    [...band.querySelectorAll('[data-question-option]')].map(words),
  ]);
const input = (el: HTMLElement, label: string) =>
  [...el.querySelectorAll('[data-question-option]')].find((row) => words(row) === label)!.querySelector('input')!;
const press = (el: HTMLElement, label: string) => act(() => input(el, label).click());

describe.skipIf(!hasDom)('tier bands', () => {
  test('bands run S to F, each in the order written, then unranked choices, the recommended row and Other', () => {
    const el = mount(doc('question-multi', MIXED, ['Recommended: Ask me next week']));
    expect(bands(el)).toEqual([['S', ['Trimpath', 'Short TTL']], ['A', ['Schemas']], ['B', ['FreeHand']]]);
    const tiers = el.querySelector('[data-question-tiers]')!;
    const after = [...tiers.parentElement!.children].slice([...tiers.parentElement!.children].indexOf(tiers) + 1);
    expect(tiers.previousElementSibling).toBeNull();
    expect(after.map((row) => (row.querySelector('textarea') ? 'Other' : words(row)))).toEqual(['Unranked', 'Ask me next week', 'Other']);
  });

  test('checkboxes pick and unpick; the answer holds plain labels in the order written', () => {
    const el = mount(doc('question-multi', MIXED));
    press(el, 'Short TTL');
    press(el, 'FreeHand');
    expect(last!.selected).toEqual(['FreeHand', 'Short TTL']);
    expect([input(el, 'Short TTL').checked, input(el, 'FreeHand').checked, input(el, 'Trimpath').checked]).toEqual([true, true, false]);
    press(el, 'FreeHand');
    expect(last!.selected).toEqual(['Short TTL']);
  });

  test('radios pick one across bands and unranked rows', () => {
    const el = mount(doc('question', MIXED));
    press(el, 'Trimpath');
    press(el, 'Unranked');
    expect(last!.selected).toEqual(['Unranked']);
    expect(input(el, 'Trimpath').checked).toBe(false);
  });

  test('the recommended tag and its Why stay with the ranked row', () => {
    const el = mount(doc('question', MIXED, ['Recommended: [A] Schemas', 'Why: it is done']));
    const band = el.querySelector('[data-question-tier="A"]')!;
    expect(band.querySelector('[data-question-tag="rec"]')).not.toBeNull();
    expect(band.textContent).toContain('it is done');
  });

  test('a settled, read-only card keeps its bands and its tick', () => {
    const el = mount(doc('question', ['- [x] [S] Done', '- [ ] [A] Not this']), true);
    expect(bands(el)).toEqual([['S', ['Done']], ['A', ['Not this']]]);
    expect([input(el, 'Done').checked, input(el, 'Done').disabled]).toEqual([true, true]);
  });

  test('the tier is named for screen readers and its letter is not document text', () => {
    const band = mount(doc('question', MIXED)).querySelector('[data-question-tier="S"]')!;
    expect(band.getAttribute('aria-label')).toBe('Tier S');
    expect(band.firstElementChild!.matches('.annotation-exclude.select-none[aria-hidden="true"][data-pinpoint-ignore]')).toBe(true);
  });

  test('picture tiles have no bands: the tier is written before the label, and the pick is the plain label', () => {
    const el = mount(doc('question', ['- [ ] [S] Foo — ![Foo](https://example.com/foo.png)', '- [ ] Bar']));
    expect(el.querySelector('[data-question-tiers]')).toBeNull();
    expect([...el.querySelectorAll('[data-question-tile-label]')].map((label) => label.textContent)).toEqual(['[S] Foo', 'Bar']);
    act(() => el.querySelector<HTMLInputElement>('[data-question-tile] input')!.click());
    expect(last!.selected).toEqual(['Foo']);
  });

  test('a question with no tiers draws its rows straight in the list', () => {
    const el = mount(doc('question', ['- [ ] [S](foo.html)', '- [ ] Two']));
    expect(el.querySelector('[data-question-tiers], [data-question-tier-rows]')).toBeNull();
    expect([...el.querySelectorAll('[data-question-option]')].map((row) => row.parentElement!.getAttribute('role'))).toEqual(['radiogroup', 'radiogroup']);
  });
});
