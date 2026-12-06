// 업로드 흐름(착수 결정 K3) - 고르는 순간 모두 읽기 시작하고, 읽기가 다 끝난 뒤 하나씩 차례로 보내며, 상태를 줄마다 남긴다

import { describe, expect, it } from "vitest";

import { buildUploadItems, decideUploadRevision, formatFileSize, pickFiles, sendInOrder, type PickedFile, type UploadPatch } from "./upload-model";

function makeFile(name: string, text = "x"): File {
  return new File([text], name);
}

/** 손으로 끝내는 읽기 - 시험이 읽기와 보내기의 차례를 정한다 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function counter() {
  let n = 0;
  return () => `u${++n}`;
}

describe("pickFiles", () => {
  it("starts reading every picked file at once, before anything is sent", () => {
    const started: string[] = [];
    const picked = pickFiles([makeFile("a.docx"), makeFile("b.docx"), makeFile("c.docx")], "asis", counter(), {
      maxBytes: null,
      read: (file) => {
        started.push(file.name);
        return new Promise<ArrayBuffer>(() => {});
      },
    });

    // 같은 이벤트 처리 안에서 셋 다 읽기 시작했다 - DRM이 고른 직후 잠깐만 풀어 주는 시간 안에
    expect(started).toEqual(["a.docx", "b.docx", "c.docx"]);
    expect(picked.map((item) => [item.id, item.side, item.name])).toEqual([
      ["u1", "asis", "a.docx"],
      ["u2", "asis", "b.docx"],
      ["u3", "asis", "c.docx"],
    ]);
  });

  it("turns a read that throws at once into a failed read instead of throwing", async () => {
    const picked = pickFiles([makeFile("locked.docx")], "tobe", counter(), {
      maxBytes: null,
      read: () => {
        throw new Error("NotReadableError");
      },
    });

    await expect(picked[0].bytes).resolves.toMatchObject({ ok: false });
  });

  it("does not read a file over the server's limit and marks it refused", () => {
    const started: string[] = [];
    const picked = pickFiles([makeFile("big.docx", "123456"), makeFile("small.docx", "12")], "asis", counter(), {
      maxBytes: 5,
      read: (file) => {
        started.push(file.name);
        return Promise.resolve(new ArrayBuffer(file.size));
      },
    });

    expect(started).toEqual(["small.docx"]);
    expect(picked.map((item) => [item.name, item.refusal, item.bytes === null])).toEqual([
      ["big.docx", "too_large", true],
      ["small.docx", null, false],
    ]);
    expect(buildUploadItems(picked).map((item) => item.state)).toEqual(["tooLarge", "reading"]);
  });
});

describe("buildUploadItems", () => {
  it("lists each picked file as reading, with its side, name and size", () => {
    const picked = pickFiles([makeFile("a.docx", "12345")], "tobe", counter(), { maxBytes: null, read: () => Promise.resolve(new ArrayBuffer(5)) });

    expect(buildUploadItems(picked)).toEqual([{ id: "u1", side: "tobe", name: "a.docx", size: 5, state: "reading", error: null }]);
  });
});

describe("sendInOrder", () => {
  it("waits for every read to finish before sending, then sends one at a time in the picked order", async () => {
    const log: string[] = [];
    const reads = ["a.docx", "b.docx"].map(() => deferred<ArrayBuffer>());
    const picked = pickFiles([makeFile("a.docx"), makeFile("b.docx")], "asis", counter(), {
      maxBytes: null,
      read: (file) => {
        const index = file.name === "a.docx" ? 0 : 1;
        return reads[index].promise.then((bytes) => {
          log.push(`read ${file.name}`);
          return bytes;
        });
      },
    });
    let open = 0;
    const running = sendInOrder(
      picked,
      async ({ name, bytes }) => {
        open += 1;
        log.push(`send ${name} (${bytes.byteLength} bytes, ${open} open)`);
        await Promise.resolve();
        open -= 1;
        return name;
      },
      () => {},
    );

    reads[1].resolve(new ArrayBuffer(2));
    await Promise.resolve();
    expect(log).toEqual(["read b.docx"]); // a가 아직 읽히는 중이라 아무것도 보내지 않았다
    reads[0].resolve(new ArrayBuffer(1));
    await running;

    expect(log).toEqual(["read b.docx", "read a.docx", "send a.docx (1 bytes, 1 open)", "send b.docx (2 bytes, 1 open)"]);
  });

  it("reports each row's states and keeps going past a failed read and a refused send", async () => {
    const picked: PickedFile[] = [
      { id: "u1", side: "asis", name: "a.docx", size: 1, bytes: Promise.resolve({ ok: true, bytes: new ArrayBuffer(1) }), refusal: null },
      { id: "u2", side: "asis", name: "b.docx", size: 1, bytes: Promise.resolve({ ok: false, error: "unreadable" }), refusal: null },
      { id: "u3", side: "asis", name: "c.docx", size: 1, bytes: Promise.resolve({ ok: true, bytes: new ArrayBuffer(1) }), refusal: null },
      { id: "u4", side: "asis", name: "d.docx", size: 1, bytes: Promise.resolve({ ok: true, bytes: new ArrayBuffer(1) }), refusal: null },
    ];
    const updates: [string, UploadPatch<string>][] = [];

    await sendInOrder(
      picked,
      async ({ name }) => {
        if (name === "c.docx") throw new Error("409");
        return `doc ${name}`;
      },
      (id, patch) => updates.push([id, patch]),
    );

    expect(updates.map(([id, patch]) => `${id} ${patch.state}`)).toEqual([
      "u1 waiting",
      "u2 readError",
      "u3 waiting",
      "u4 waiting",
      "u1 sending",
      "u1 done",
      "u3 sending",
      "u3 sendError",
      "u4 sending",
      "u4 done",
    ]);
    expect(updates.find(([id, patch]) => id === "u1" && patch.state === "done")?.[1].result).toBe("doc a.docx");
    expect(updates.find(([id]) => id === "u2")?.[1].error).toBe("unreadable");
    expect(String(updates.find(([id, patch]) => id === "u3" && patch.state === "sendError")?.[1].error)).toContain("409");
  });

  it("lets go of each file's bytes as soon as its send ends, and skips files it did not read", async () => {
    const picked: PickedFile[] = [
      { id: "u1", side: "tobe", name: "a.docx", size: 1, bytes: Promise.resolve({ ok: true, bytes: new ArrayBuffer(1) }), refusal: null },
      { id: "u2", side: "tobe", name: "big.docx", size: 9, bytes: null, refusal: "too_large" },
      { id: "u3", side: "tobe", name: "c.docx", size: 1, bytes: Promise.resolve({ ok: true, bytes: new ArrayBuffer(1) }), refusal: null },
    ];
    const heldWhileSending: string[][] = [];
    const sent: string[] = [];

    await sendInOrder(
      picked,
      async ({ name }) => {
        heldWhileSending.push(picked.filter((item) => item.bytes !== null).map((item) => item.name));
        sent.push(name);
      },
      () => {},
    );

    expect(sent).toEqual(["a.docx", "c.docx"]);
    expect(heldWhileSending).toEqual([["a.docx", "c.docx"], ["c.docx"]]);
    expect(picked.every((item) => item.bytes === null)).toBe(true);
  });
});

describe("decideUploadRevision", () => {
  it("takes the upload's revision only when it is the next one, and reloads when someone else wrote in between", () => {
    expect(decideUploadRevision(4, 5)).toBe("take");
    expect(decideUploadRevision(4, 6)).toBe("reload");
    expect(decideUploadRevision(4, 4)).toBe("reload");
    expect(decideUploadRevision(null, 5)).toBe("reload");
  });
});

describe("formatFileSize", () => {
  it("shows KB under a megabyte and MB with one decimal above", () => {
    expect(formatFileSize(10)).toBe("1 KB");
    expect(formatFileSize(1536)).toBe("2 KB");
    expect(formatFileSize(3 * 1024 * 1024 + 100_000)).toBe("3.1 MB");
  });
});
