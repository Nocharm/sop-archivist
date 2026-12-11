// @vitest-environment jsdom
/** The practice invite shows once per browser, and once per tab when storage is blocked. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("practice prefs", () => {
  it("remembers in this browser that the practice was offered", async () => {
    const first = await import("./practice-prefs");
    expect(first.readPracticeSeen()).toBe(false);
    first.markPracticeSeen();
    vi.resetModules();
    expect((await import("./practice-prefs")).readPracticeSeen()).toBe(true);
  });

  it("does not ask again in this tab when storage is blocked", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { markPracticeSeen, readPracticeSeen } = await import("./practice-prefs");
    expect(readPracticeSeen()).toBe(false);
    markPracticeSeen();
    expect(readPracticeSeen()).toBe(true);
  });
});
