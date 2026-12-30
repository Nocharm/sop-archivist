// 결과 Excel API의 주소 - 미리보기와 받기가 fetch에 넘기는 주소를 고정한다(`/api`는 lib/api.ts가 한 번만 붙인다 - 두 번 붙어 404가 났다)
import { afterEach, describe, expect, it, vi } from "vitest";

import { setAuthToken } from "./api";
import { downloadExport, getExportPreview } from "./api-export";

afterEach(() => {
  vi.unstubAllGlobals();
  setAuthToken(null);
});

function stubFetch(response: Response) {
  const fetchMock = vi.fn<typeof fetch>(async () => response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const sentUrl = (fetchMock: ReturnType<typeof stubFetch>) => String(fetchMock.mock.calls[0]?.[0]);

describe("export API addresses", () => {
  it("reads the preview from /api/bundles/<id>/export/preview", async () => {
    const fetchMock = stubFetch(new Response(JSON.stringify({ file_name: "x.xlsx", remaining: 0, unresolved: [], sheets: [] }), { status: 200 }));

    await getExportPreview(4);

    expect(sentUrl(fetchMock)).toMatch(/^\/api\/bundles\/4\/export\/preview(\?app_version=[^&]*)?$/);
  });

  it("asks for the window around a paragraph only when the bottom sheet names one", async () => {
    const fetchMock = stubFetch(new Response(JSON.stringify({ file_name: "x.xlsx", remaining: 0, unresolved: [], sheets: [] }), { status: 200 }));

    await getExportPreview(4, undefined, 812);

    expect(sentUrl(fetchMock)).toMatch(/^\/api\/bundles\/4\/export\/preview\?around_paragraph=812(&app_version=[^&]*)?$/);
  });

  it("downloads from /api/bundles/<id>/export.xlsx and keeps the server's file name", async () => {
    const fetchMock = stubFetch(new Response("xlsx", { status: 200, headers: { "Content-Disposition": 'attachment; filename="Restructuring_20261204-0930_SYNTHETIC.xlsx"' } }));

    const { fileName } = await downloadExport(4, "fallback.xlsx");

    expect(sentUrl(fetchMock)).toMatch(/^\/api\/bundles\/4\/export\.xlsx(\?app_version=[^&]*)?$/);
    expect(fileName).toBe("Restructuring_20261204-0930_SYNTHETIC.xlsx");
  });

  it("reads what the file was built from out of the headers, null when a proxy dropped them", async () => {
    stubFetch(new Response("xlsx", { status: 200, headers: { "X-Bundle-Revision": "12", "X-Row-Layout": "each" } }));
    expect((await downloadExport(4, "fallback.xlsx")).basis).toEqual({ revision: 12, row_layout: "each" });

    stubFetch(new Response("xlsx", { status: 200 }));
    expect((await downloadExport(4, "fallback.xlsx")).basis).toBeNull();
  });
});
