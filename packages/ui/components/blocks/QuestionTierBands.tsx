/**
 * A question's ranked choices (`- [ ] [S] Foo`) as a tier list: one calm
 * container, a band per tier used (S first), each a slim tinted rail with its
 * letter beside the tier's choice rows. The rows are the card's own, drawn by
 * `renderRow`, so a ranked choice picks, tints and annotates as any other.
 */
import React from 'react';
import { QUESTION_TIERS, type QuestionChoice, type QuestionTier } from '@plannotator/core/question-block';

/** One hue per tier, at a middle lightness: the letter is mixed toward the
 *  theme's own foreground, so it reads on light and dark without a second set. */
const TIER_HUE: Record<QuestionTier, string> = {
  S: 'oklch(0.6 0.16 15)',
  A: 'oklch(0.68 0.13 70)',
  B: 'oklch(0.6 0.13 255)',
  C: 'oklch(0.62 0.1 160)',
  D: 'oklch(0.6 0.1 300)',
  F: 'oklch(0.6 0.012 75)',
};

const railStyle = (hue: string): React.CSSProperties => ({
  background: `color-mix(in oklab, ${hue} 11%, transparent)`,
  borderInlineStart: `2.5px solid color-mix(in oklab, ${hue} 75%, transparent)`,
  color: `color-mix(in oklab, ${hue} 35%, var(--foreground))`,
});

export function QuestionTierBands({ choices, renderRow }: {
  choices: readonly QuestionChoice[];
  /** The card's row for a choice, by its index in `choices`. */
  renderRow: (choice: QuestionChoice, index: number) => React.ReactNode;
}) {
  const ranked = choices.map((choice, index) => ({ choice, index }));
  return (
    // The radius is inline: the Inbox rounds every direct child of the choices as a row.
    <div className="mb-1 divide-y divide-border/55 overflow-hidden border border-border/70" style={{ borderRadius: 8 }} data-question-tiers="">
      {QUESTION_TIERS.map((tier) => {
        const rows = ranked.filter(({ choice }) => choice.tier === tier);
        return rows.length > 0 && (
          <div key={tier} role="group" aria-label={`Tier ${tier}`} className="flex" data-question-tier={tier}>
            <span
              className="annotation-exclude select-none flex w-9 shrink-0 items-center justify-center font-mono text-[13px] font-semibold"
              style={railStyle(TIER_HUE[tier])}
              aria-hidden="true"
              data-pinpoint-ignore=""
            >
              {tier}
            </span>
            <div className="grid min-w-0 flex-1 gap-0.5 p-1" data-question-tier-rows="">
              {rows.map(({ choice, index }) => renderRow(choice, index))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
