import { describe, expect, it } from "vitest";

import { describePlaces, groupPlaces, type PlaceLabel } from "./place-label";

const place = (cardId: number, docId: number | null, docNo: string, step: string): PlaceLabel => ({
  cardId, paragraphId: cardId, path: `${docNo} ${step}`, docId, docNo, docTitle: "Synthetic", step, title: "", firstText: "",
});

describe("places grouped by document", () => {
  const places = [place(1, 10, "SOP-1", "6.1"), place(2, 20, "WI-2", "1.2"), place(3, 10, "SOP-1", "6.2"), place(4, 20, "WI-2", "1.3")];

  it("names each document once and keeps the order the places came in", () => {
    expect(groupPlaces(places).map((doc) => [doc.docNo, doc.places.map((item) => item.step)])).toEqual([["SOP-1", ["6.1", "6.2"]], ["WI-2", ["1.2", "1.3"]]]);
  });

  it("writes several places in one line, without the document when the card has only one", () => {
    expect(describePlaces(places, false)).toBe("SOP-1 6.1, 6.2 · WI-2 1.2, 1.3");
    expect(describePlaces([places[0], places[2]], true)).toBe("6.1, 6.2");
  });

  it("puts Deleted, which has no document, in a group of its own", () => {
    expect(groupPlaces([place(1, null, "", "Deleted"), places[0]]).map((doc) => doc.docNo)).toEqual(["", "SOP-1"]);
  });
});
