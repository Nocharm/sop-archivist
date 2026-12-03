import { describe, expect, it } from "vitest";

import { formatAliases, parseAliases } from "./axis-admin-model";

describe("aliases text", () => {
  it("splits on commas, trims, drops empties and case-insensitive duplicates", () => {
    expect(parseAliases(" PA, P-A ,, pa ,Plant-A")).toEqual(["PA", "P-A", "Plant-A"]);
    expect(parseAliases("")).toEqual([]);
  });

  it("caps each alias and the count to the server limits", () => {
    expect(parseAliases("x".repeat(150))[0]).toHaveLength(100);
    expect(parseAliases(Array.from({ length: 30 }, (_, index) => `a${index}`).join(","))).toHaveLength(20);
  });

  it("round-trips through the box", () => {
    expect(parseAliases(formatAliases(["PA", "P-A"]))).toEqual(["PA", "P-A"]);
  });
});
