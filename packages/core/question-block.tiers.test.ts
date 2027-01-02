/**
 * Ranked choices (`- [ ] [S] Foo — why`).
 *
 * What regresses if this fails: the tier shows as label text, or leaks into
 * the answer the agent reads; `Recommended:` or a saved answer that quotes
 * the label with its tier stops naming its choice; or a link, a marker or a
 * bare word that only looks like a tier is taken out of a label.
 */
import { describe, expect, test } from "bun:test";
import { checkInboxAnswer, parseInboxQuestionBlocks } from "./inbox-questions";
import {
  canonicalQuestionAnswer,
  emptyQuestionAnswer,
  isRecommendedQuestionAnswer,
  parseQuestionBlock,
  recommendedQuestionAnswer,
  type ParsedQuestion,
} from "./question-block";

const PROMPT = "Which Radar picks should we land?";
const parse = (choices: string[], after: string[] = [], kind = "question-multi") =>
  parseQuestionBlock(kind, [PROMPT, "", ...choices, "", ...after].join("\n"))!;
const ranks = (q: ParsedQuestion) => q.choices.map((c) => [c.tier, c.label, c.description]);
const recommended = (q: ParsedQuestion) => q.choices.filter((c) => c.recommended).map((c) => c.label);
const indexed = (question: ParsedQuestion) => ({ line: 1, question });
const picked = (q: ParsedQuestion, ...selected: string[]) => canonicalQuestionAnswer(q, { ...emptyQuestionAnswer(indexed(q)), selected }).selected;

describe("tiers on question choices", () => {
  test("every tier leaves the label, in the order written, and unranked choices are untouched", () => {
    const q = parse([
      "- [ ] [B] FreeHand — 45% cheaper",
      "- [ ] [S] GOFLAGS=-trimpath — 0/60 to 60/60",
      "- [ ] Nothing yet — wait",
      "- [x] [A] tfschemas",
      "- [ ] [C] Cc",
      "- [ ] [D] Dd",
      "- [ ] [F] Ff",
    ]);
    expect(ranks(q)).toEqual([
      ["B", "FreeHand", "45% cheaper"],
      ["S", "GOFLAGS=-trimpath", "0/60 to 60/60"],
      [undefined, "Nothing yet", "wait"],
      ["A", "tfschemas", undefined],
      ["C", "Cc", undefined],
      ["D", "Dd", undefined],
      ["F", "Ff", undefined],
    ]);
    expect(q.choices[3]!.settled).toBe(true);
    expect(q.choices[2]!.aliases).toBeUndefined();
    expect(q.key).toBe(parse(["- [ ] FreeHand"]).key);
  });

  test("plain bullets are ranked too", () => {
    expect(ranks(parse(["- [A] One — why", "- Two"]))).toEqual([["A", "One", "why"], [undefined, "Two", undefined]]);
  });

  for (const label of ["[S](foo.html)", "[S](foo.html) Foo", "[s] Foo", "[E] Foo", "[SS] Foo", "[S]Foo", "S Foo", "Foo [S]", "[S]"]) {
    test(`${label} is label text`, () => {
      const [choice] = parse([`- [ ] ${label}`, "- [ ] Bar"]).choices;
      expect([choice!.tier, choice!.label, choice!.aliases]).toEqual([undefined, label, undefined]);
    });
  }

  test("a [Recommended] marker is no tier, and both can be on one label", () => {
    const q = parse(["- [ ] [Recommended] Foo", "- [ ] [A] Bar (Recommended)", "- [ ] [S] Baz"]);
    expect(ranks(q)).toEqual([[undefined, "Foo", undefined], ["A", "Bar", undefined], ["S", "Baz", undefined]]);
    expect(recommended(q)).toEqual(["Foo", "Bar"]);
    expect(picked(q, "[A] Bar", "[A] Bar (Recommended)")).toEqual(["Bar"]);
  });

  test("labels that differ only by their tier stay as written", () => {
    expect(ranks(parse(["- [ ] [S] Foo", "- [ ] [A] Foo", "- [ ] [B] Bar"]))).toEqual([
      [undefined, "[S] Foo", undefined],
      [undefined, "[A] Foo", undefined],
      ["B", "Bar", undefined],
    ]);
  });

  test("the Inbox's record and its card read one label, alias and tier when a choice's After is a picture", () => {
    const inner = [PROMPT, "", "- [ ] [S] Foo", "    After: ![New](new.png)", "- [ ] [A] Bar (Recommended)"];
    const card = parseQuestionBlock("question", inner.join("\n"), { optionLines: true, changeLines: true })!;
    const [record] = parseInboxQuestionBlocks([":::question", ...inner, ":::"].join("\n"));
    expect(ranks(card)).toEqual([["S", "Foo", undefined], ["A", "Bar", undefined]]);
    expect(card.choices[0]!.after).toBeDefined();
    expect(record!.parsed.choices.map((c) => c.label)).toEqual(["Foo", "Bar"]);
    expect(record!.parsed.aliases).toEqual(card.choices.map((c) => c.aliases ?? null));
    const pick = { v: 1, key: card.key, kind: "single", prompt: PROMPT, selected: ["Foo"] };
    expect(checkInboxAnswer(record!, pick, "answer")).toMatchObject({ ok: true, answer: { selected: ["Foo"] } });
  });

  test("a picture choice is ranked as any other", () => {
    const q = parse(["- [ ] [S] Foo — ![Foo](foo.png)", "- [ ] [A] Bar"]);
    expect(ranks(q)).toEqual([["S", "Foo", undefined], ["A", "Bar", undefined]]);
    expect(q.choices[0]!.image?.src).toBe("foo.png");
  });

  // [choices, labels and tiers read, the Recommended: line, the choice it names]
  const TWINS: [string[], [string | undefined, string][], string, number][] = [
    [["[S] Foo (Recommended)", "Foo"], [[undefined, "[S] Foo"], [undefined, "Foo"]], "Foo", 1],
    [["[S] Foo (Recommended)", "Foo"], [[undefined, "[S] Foo"], [undefined, "Foo"]], "[S] Foo", 0],
    [["[S] [Recommended] Foo", "Foo"], [[undefined, "[S] Foo"], [undefined, "Foo"]], "Foo", 1],
    [["[S] Foo (Recommended)", "[A] Foo"], [[undefined, "[S] Foo"], [undefined, "[A] Foo"]], "[A] Foo", 1],
    // No tier: the marked label cannot lose its marker, and the other's own label still wins.
    [["Foo (Recommended)", "Foo"], [[undefined, "Foo (Recommended)"], [undefined, "Foo"]], "Foo", 1],
    [["Foo (Recommended)", "Foo"], [[undefined, "Foo (Recommended)"], [undefined, "Foo"]], "foo", 1],
  ];
  for (const [labels, read, line, hit] of TWINS) {
    test(`${labels.join(" / ")}, Recommended: ${line} names choice ${hit + 1}`, () => {
      const choices = labels.map((label) => `- [ ] ${label}`);
      const q = parse(choices, [`Recommended: ${line}`], "question");
      expect(q.choices.map((c) => [c.tier, c.label])).toEqual(read);
      expect(q.choices.map((c) => c.recommended)).toEqual([hit === 0, hit === 1]);
      // With no line, the marker itself is the recommendation.
      expect(parse(choices, [], "question").choices.map((c) => c.recommended)).toEqual([true, false]);
    });
  }

  const CHOICES = ["- [ ] [S] Foo — first", "- [ ] [A] Bar (Recommended) — second", "- [ ] Baz"];
  for (const [line, labels] of [
    ["Foo", ["Foo"]],
    ["[S] Foo", ["Foo"]],
    ["[S] Foo — it is fastest", ["Foo"]],
    ["[S] Foo, [A] Bar", ["Foo", "Bar"]],
    ["Foo and Baz", ["Foo", "Baz"]],
  ] as const) {
    test(`Recommended: ${line}`, () => {
      const q = parse(CHOICES, [`Recommended: ${line}`]);
      expect(recommended(q)).toEqual([...labels]);
      expect(q.suggestedText).toBeUndefined();
      const answer = recommendedQuestionAnswer(indexed(q))!;
      expect(answer.selected).toEqual([...labels]);
      expect(isRecommendedQuestionAnswer(answer, recommended(q), q.suggestedText)).toBe(true);
    });
  }

  test("a saved answer selects its choice with or without the tier", () => {
    const q = parse(CHOICES);
    expect(picked(q, "[S] Foo", "Baz")).toEqual(["Foo", "Baz"]);
    expect(picked(q, "Foo")).toEqual(["Foo"]);
  });

  test("an Inbox record stored before tiers were read takes the card's plain label", () => {
    const body = [":::question", PROMPT, "", "- [ ] [S] Foo", "- [ ] [A] Bar", "", "Recommended: [S] Foo", ":::"].join("\n");
    const [now] = parseInboxQuestionBlocks(body);
    expect(now!.parsed.choices.map((c) => c.label)).toEqual(["Foo", "Bar"]);
    const stored = {
      ...now!,
      parsed: {
        ...now!.parsed,
        choices: now!.parsed.choices.map((c, i) => ({ ...c, label: ["[S] Foo", "[A] Bar"][i]! })),
        aliases: [null, null],
      },
    };
    const pick = { v: 1, key: now!.key, kind: "single", prompt: PROMPT, selected: ["Foo"] };
    expect(checkInboxAnswer(stored, pick, "answer")).toMatchObject({ ok: true, answer: { selected: ["[S] Foo"] } });
    // Stored with a marker behind the tier, which builds before tiers left in the label.
    const marked = { ...stored, parsed: { ...stored.parsed, choices: stored.parsed.choices.map((c, i) => (i === 0 ? { ...c, label: "[S] [Recommended] Foo" } : c)) } };
    expect(checkInboxAnswer(marked, pick, "answer")).toMatchObject({ ok: true, answer: { selected: ["[S] [Recommended] Foo"] } });
    // And the other way: a window from before tiers picks the label as written.
    expect(checkInboxAnswer(now!, { ...pick, selected: ["[S] Foo"] }, "answer")).toMatchObject({ ok: true, answer: { selected: ["Foo"] } });
  });
});
