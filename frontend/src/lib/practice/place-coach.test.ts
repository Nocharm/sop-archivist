/** The guide box stands beside the lit spot, never over any lit spot, and falls back to the bottom centre. */

import { describe, expect, it } from "vitest";

import { placeCoach } from "./place-coach";

const VIEW = { left: 0, top: 44, width: 1440, height: 856 };
const SIZE = { width: 320, height: 180 };

describe("placeCoach", () => {
  it("stands to the right of the first spot", () => {
    expect(placeCoach([{ left: 100, top: 300, width: 300, height: 30 }], SIZE, VIEW)).toEqual({ left: 414, top: 300 });
  });

  it("goes left when the right is taken by the screen edge", () => {
    expect(placeCoach([{ left: 1000, top: 800, width: 400, height: 40 }], SIZE, VIEW)).toEqual({ left: 666, top: 708 });
  });

  it("skips a side that would cover another lit spot", () => {
    const holes = [{ left: 100, top: 300, width: 300, height: 30 }, { left: 500, top: 310, width: 100, height: 30 }];
    expect(placeCoach(holes, SIZE, VIEW)).toEqual({ left: 100, top: 344 });
  });

  it("falls back to the bottom centre", () => {
    const bottom = { left: 560, top: 708 };
    expect(placeCoach([], SIZE, VIEW)).toEqual(bottom);
    expect(placeCoach([{ left: 0, top: 44, width: 1440, height: 856 }], SIZE, VIEW)).toEqual(bottom);
  });
});
