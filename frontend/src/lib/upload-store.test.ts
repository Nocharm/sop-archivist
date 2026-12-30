// 업로드의 탭 메모리 - 화면을 떠나도 보내기가 이어지고, 같은 번호 파일은 사라지지 않고 기다리며, 묻는 동안에는 보내지 않는지 본다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DocumentWrite, SopDocument } from "./api-documents";
import type { PickedFile } from "./upload-model";

const api = vi.hoisted(() => ({
  /** 이미 있는 문서 - 파일 이름 → 문서 id */
  existing: {} as Record<string, number>,
  sent: [] as string[],
  revision: 0,
  /** 있으면 업로드가 이것을 기다린다 */
  gate: null as Promise<void> | null,
  refused: new Set<string>(),
}));
vi.mock("./api-documents", () => ({
  findSameNumbers: async (_bundleId: number, body: { file_names: string[] }) => body.file_names.map((name) => ({ file_name: name, document_id: api.existing[name] ?? null })),
  uploadDocument: async (bundleId: number, { fileName }: { fileName: string }): Promise<DocumentWrite> => {
    api.sent.push(`${bundleId}:${fileName}`);
    if (api.gate !== null) await api.gate;
    if (api.refused.has(fileName)) throw new Error("refused");
    api.revision += 1;
    return { document: makeDocument(fileName), bundle_revision: api.revision } as DocumentWrite;
  },
}));
vi.mock("./bundle-store", () => ({ loadBundle: async () => undefined, readBundleRevision: () => api.revision - 1, setBundleRevision: () => undefined }));

const store = await import("./upload-store");

const makeDocument = (fileName: string) => ({ id: 900, file_name: fileName, side: "tobe", ask_side: fileName.startsWith("old") }) as SopDocument;
const pick = (...names: string[]): PickedFile[] =>
  names.map((name) => ({ id: name, side: "tobe", name, size: 1, bytes: Promise.resolve({ ok: true, bytes: new ArrayBuffer(1) }), refusal: null }));
const settle = async () => {
  for (let i = 0; i < 50; i += 1) await Promise.resolve();
};
const readRows = (bundleId = 1) => store.readUploads(bundleId).items.map((item) => [item.name, item.state]);
function openGate() {
  let release!: () => void;
  api.gate = new Promise((done) => (release = done));
  return () => {
    api.gate = null;
    release();
  };
}

const left = vi.fn();
const uploaded = vi.fn();
const page = { onUploaded: uploaded };
let stops: (() => void)[] = [];
const openPage = (bundleId = 1) => {
  const close = store.registerUploadPage(bundleId, { ...page });
  stops.push(close);
  return close;
};

beforeEach(() => {
  Object.assign(api, { existing: {}, sent: [], revision: 0, gate: null, refused: new Set() });
  left.mockReset();
  uploaded.mockReset();
  stops = [store.onUploadsLeft(left)];
});
afterEach(() => {
  for (const stop of stops) stop();
  store.clearUploads();
});

describe("upload store", () => {
  it("parks a same-number file while Documents is closed, sends the rest, and says so once", async () => {
    api.existing = { same: 5 };
    const release = openGate();
    const leave = openPage();
    store.addUploads(1, pick("same", "a", "b"));
    await settle();
    expect(readRows()).toEqual([["same", "reading"], ["a", "sending"], ["b", "waiting"]]);
    leave();
    release();
    await settle();

    expect(api.sent).toEqual(["1:a", "1:b"]);
    expect(readRows()).toEqual([["same", "waiting"]]);
    expect(left.mock.calls).toEqual([[1, 1]]);
    expect(store.hasPendingUploads()).toBe(true); // 어느 단계에서든 탭을 닫을 때 묻는다

    openPage();
    expect(store.readUploads(1).question).toMatchObject({ documentId: 5, file: { name: "same" } });
    expect(left).toHaveBeenCalledTimes(1);
  });

  it("asks only when nothing is being read or sent, and says nothing while Documents is open", async () => {
    api.existing = { same: 5 };
    const release = openGate();
    openPage();
    store.addUploads(1, pick("same"));
    store.addUploads(1, pick("later"));
    await settle();
    expect(readRows()).toEqual([["same", "waiting"], ["later", "sending"]]);
    expect(store.readUploads(1).question).toBeNull();
    release();
    await settle();
    expect(store.readUploads(1).question?.file.name).toBe("same");
    expect(left).not.toHaveBeenCalled();
  });

  it("holds a later batch while the window is open and Replace runs, then sends it", async () => {
    api.existing = { same: 5 };
    openPage();
    store.addUploads(1, pick("same"));
    await settle();
    expect(store.openQuestion(1, "same")).toBe(true);
    store.addUploads(1, pick("later"));
    store.beginReplace(1);
    await settle();
    expect(api.sent).toEqual([]); // 지금 보내면 revision이 올라 바꾸기가 409로 거절된다
    expect(store.openQuestion(1, "same")).toBe(false);

    store.finishReplace(1, makeDocument("same"));
    await settle();
    expect(api.sent).toEqual(["1:later"]);
    expect(readRows()).toEqual([]);
  });

  it("asks same-number files one at a time - a new document goes before later picks, a cancelled one goes away", async () => {
    api.existing = { first: 5, second: 5 };
    openPage();
    store.addUploads(1, pick("first", "second"));
    await settle();
    store.openQuestion(1, "first");
    store.addUploads(1, pick("later"));
    store.answerQuestion(1, "first", "new");
    await settle();
    expect(api.sent).toEqual(["1:first", "1:later"]);

    expect(store.readUploads(1).question?.file.name).toBe("second");
    store.openQuestion(1, "second");
    store.answerQuestion(1, "second", "closed");
    await settle();
    expect(api.sent).toHaveLength(2);
    expect(readRows()).toEqual([]);
    expect(store.hasPendingUploads()).toBe(false);
  });

  it("keeps the file when Documents is left with the window open, and drops the late answer", async () => {
    api.existing = { same: 5 };
    const leave = openPage();
    store.addUploads(1, pick("same"));
    await settle();
    store.openQuestion(1, "same");
    leave(); // 브라우저 뒤로 가기
    store.answerQuestion(1, "same", "new");
    await settle();
    expect(api.sent).toEqual([]);
    openPage();
    expect(store.openQuestion(1, "same")).toBe(true);
  });

  it("does not ask again while a replace started before leaving is still running", async () => {
    api.existing = { same: 5 };
    const leave = openPage();
    store.addUploads(1, pick("same"));
    await settle();
    store.openQuestion(1, "same");
    store.beginReplace(1);
    leave();
    expect(store.readUploads(1).question).toBeNull();
    store.finishReplace(1, null); // 거절됐다 - 창이 없으니 알리고 다시 물을 차례로
    expect(left.mock.calls).toEqual([[1, 1]]);
    expect(store.readUploads(1).question?.file.name).toBe("same");

    const second = openPage();
    store.openQuestion(1, "same");
    store.beginReplace(1);
    second();
    openPage(); // 바꾸는 사이 돌아왔다 - 먼저 읽은 목록일 수 있어 다시 읽게 한다
    store.finishReplace(1, makeDocument("same"));
    expect(uploaded.mock.calls).toEqual([[expect.objectContaining({ file_name: "same" }), true]]);
    expect(readRows()).toEqual([]);
  });

  it("keeps refused rows until they are dismissed, and the old-format question for the return", async () => {
    api.refused = new Set(["bad"]);
    store.addUploads(1, pick("bad", "old format"));
    await settle();
    expect(readRows()).toEqual([["bad", "sendError"]]);
    expect(left.mock.calls).toEqual([[1, 1]]);
    expect(store.hasPendingUploads()).toBe(false);
    expect(store.readUploads(1).sideQuestions.queue).toEqual([900]);
    store.dismissUpload(1, "bad");
    store.finishUploadSideQuestion(1, 900);
    expect(store.readUploads(1)).toMatchObject({ items: [], sideQuestions: { queue: [] } });
  });

  it("keeps two bundles apart", async () => {
    api.existing = { same: 5 };
    openPage(2);
    store.addUploads(1, pick("same"));
    store.addUploads(2, pick("same", "b"));
    await settle();
    expect(left.mock.calls).toEqual([[1, 1]]);
    expect(readRows(2)).toEqual([["same", "waiting"]]);
    store.dropUploads(1);
    expect(readRows(1)).toEqual([]);
    expect(store.hasPendingUploads()).toBe(true);
  });

  it("sends nothing more after sign-out or a user switch", async () => {
    api.existing = { same: 5 };
    const release = openGate();
    store.addUploads(1, pick("a", "b", "same"));
    await settle();
    store.clearUploads();
    release();
    await settle();
    expect(api.sent).toEqual(["1:a"]);
    expect(store.readUploads(1)).toBe(store.EMPTY_UPLOADS);
    expect(left).not.toHaveBeenCalled();
    expect(store.hasPendingUploads()).toBe(false);
  });
});
