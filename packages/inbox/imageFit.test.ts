/**
 * How a picture in a message body is sized (approval "inbox-inline-image-fit", 2026-11-10): whole, inside the
 * column and at most 280 px high, never drawn larger than its file; only a picture
 * more than three times as tall as wide is cut, to its top. inbox.css draws the same numbers from
 * `--ib-nw` / `--ib-nh`; the browser proof is tests/e2e/inbox-worst-case.spec.ts.
 */
import { expect, test } from 'bun:test';
import { fitMessageImage } from './images';

const WINDOW = { width: 2880, height: 1800 };
const PHONE = { width: 1170, height: 2532 };
const CROP = { width: 300, height: 120 };
const SHEET = { width: 3000, height: 600 };
const PAGE = { width: 800, height: 4000 };
const CHART = { width: 1200, height: 800 };
const ICON = { width: 48, height: 48 };

const drawn = (size: { width: number; height: number }, column: number) => {
  const fit = fitMessageImage(size, column);
  return { width: Math.round(fit.width), height: Math.round(fit.height), cut: fit.cut };
};

test('a wide picture fills a narrow column and keeps its shape; the height cap takes over in a wider pane', () => {
  expect(drawn(WINDOW, 358)).toEqual({ width: 358, height: 224, cut: false });
  // 520 wide would be 325 high: the cap draws it 448 wide instead, at every wider column too.
  for (const column of [520, 900, 1400]) expect(drawn(WINDOW, column)).toEqual({ width: 448, height: 280, cut: false });
  expect(drawn(CHART, 900)).toEqual({ width: 420, height: 280, cut: false });
  expect(drawn(SHEET, 520)).toEqual({ width: 520, height: 104, cut: false });
  expect(drawn(SHEET, 2000)).toEqual({ width: 1400, height: 280, cut: false });
});

test('a phone-shaped picture is drawn whole at the cap, not cut and not blown up to the column', () => {
  for (const column of [358, 900]) expect(drawn(PHONE, column)).toEqual({ width: 129, height: 280, cut: false });
});

test('a small picture stays its own size at every width', () => {
  for (const column of [358, 520, 900, 1400]) {
    expect(drawn(CROP, column)).toEqual({ width: 300, height: 120, cut: false });
    expect(drawn(ICON, column)).toEqual({ width: 48, height: 48, cut: false });
  }
  // Narrower than the picture: the column wins, the shape stays.
  expect(drawn(CROP, 150)).toEqual({ width: 150, height: 60, cut: false });
});

test('only a picture more than three times as tall as wide is cut: column width, its top, down to the cap', () => {
  expect(drawn(PAGE, 900)).toEqual({ width: 800, height: 280, cut: true });
  expect(drawn(PAGE, 358)).toEqual({ width: 358, height: 280, cut: true });
  // Exactly three times as tall is not "more than": whole, at the cap.
  expect(drawn({ width: 400, height: 1200 }, 900)).toEqual({ width: 93, height: 280, cut: false });
  // Long but short enough to fit under the cap: whole, at its own size, nothing to show.
  expect(drawn({ width: 60, height: 240 }, 900)).toEqual({ width: 60, height: 240, cut: false });
});

test('nothing is ever drawn larger than its file, wider than the column or taller than 280 px', () => {
  for (const size of [WINDOW, PHONE, CROP, SHEET, PAGE, CHART, ICON]) {
    for (const column of [358, 520, 900, 1400]) {
      const fit = fitMessageImage(size, column);
      expect(fit.width).toBeLessThanOrEqual(Math.min(column, size.width) + 0.001);
      expect(fit.height).toBeLessThanOrEqual(280.001);
      if (!fit.cut) expect(fit.width / fit.height).toBeCloseTo(size.width / size.height, 6);
    }
  }
});
