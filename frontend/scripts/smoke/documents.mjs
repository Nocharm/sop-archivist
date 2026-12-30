// Smoke steps for the Documents step: upload to both columns, Ready rows, editing the info, refusing a PDF, deleting, opening a document in Assign,
// opening the original file of a row as pages in a window, deleting a To-be document that a paragraph went to (Target removed in Assign),
// re-reading a document on either side from its stored extraction (the confirm counts the mappings and paragraph edits it removes - v3 step 6),
// a shape flowchart drawn by the server as a simplified PNG (scope 1 H).
// Run through ../pw-smoke-sop.mjs (ONLY="documents:"). The seeded bundles are read only; the upload step makes its own bundle and deletes it.
// The .docx files are the seed's demo documents (backend scripts/demo_docs.py), written to a temp folder with the backend python.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BACKEND_DIR, BASE, T, callApi, check, findBackendPython, getText, koBundleId, runStep, wait } from "./common.mjs";

// 업로드 · 추출(자식 프로세스 둘)이 파일마다 몇 초 걸린다
const UPLOAD_T = 90000;
// 원본 보기는 그리개(docx-preview)를 처음 불러와 그린다 - 개발 서버에서는 그 묶음을 처음 짓느라 오래 걸린다
const ORIGINAL_T = 60000;
const ASIS_FILES = ["SYNTHETIC_SOP-QA-0101 Balance use v1.0.docx", "SYNTHETIC_SOP-QA-0102 Cleaning v2.0.docx"];
// 템플릿 꼴의 합성 WI(backend scripts/synthetic_tobe.py) - 번호는 파일 이름에서, 판(1.0)은 문서 첫 장의 변경 요약 표에서 읽힌다
const TOBE_FILE = "SYNTHETIC_tobe_WI-QA-0201.docx";
const PDF_FILE = "SYNTHETIC_scan.pdf";
// 공장 · 기기 값(N07) - 제목에 (PA)가 있는 As-is(값 목록의 Plant A 별칭)와, 시드가 값 목록과 함께 올려 두는 합성 문서 둘
const PLANT_ASIS_FILE = "SYNTHETIC_SOP-QA-0103 Balance check (PA) v1.0.docx";
// 옛 꼴 문서(N05) - 변경 요약 표와 타자 번호 제목뿐이라 To-be로 올리면 SOP 20점이고 "To-be가 맞나요?" 창이 열린다
const OLD_FORMAT_FILE = "SYNTHETIC_SOP-QA-0104 Old format v3.0.docx";
// 도형 흐름도(1차 H) - 데모 문서에는 도형 그림이 없어 단계가 합성 XML 부품으로 그 자리에서 쓴다(인자: 쓸 파일 경로)
const FLOW_FILE = "SYNTHETIC_asis_flowchart.docx";
const FLOW_DOCX_PY = [
  "import sys",
  "from tests.docx_factory import build_docx, make_canvas_run, make_grid_table, p",
  "cell = f\"<w:tr><w:tc>{p('Process flow')}</w:tc><w:tc><w:p>{make_canvas_run(grouped=True)}</w:p></w:tc></w:tr>\"",
  "body = p('1. Purpose') + f'<w:p>{make_canvas_run(wrapped=True)}</w:p>' + make_grid_table(2, cell) + p('2. Scope')",
  "open(sys.argv[1], 'wb').write(build_docx(body))",
].join("\n");

// 고친 파일로 바꾸기 - 번호가 같고 글 한 줄만 다른 합성 문서 둘을 단계가 그 자리에서 쓴다(인자: 폴더)
const EDITED_FILES = ["SYNTHETIC_SOP-QA-0106 Edited file v1.0.docx", "SYNTHETIC_SOP-QA-0106 Edited file v2.0.docx"];
const EDITED_TEXTS = ["Synthetic sentence of the first file.", "Synthetic sentence of the edited file."];
const EDITED_DOCX_PY = [
  "import pathlib, sys",
  "from tests.docx_factory import build_docx, p",
  `for name, text in zip(${JSON.stringify(EDITED_FILES)}, ${JSON.stringify(EDITED_TEXTS)}):`,
  "    body = p('1. Purpose') + p(text) + p('2. Scope') + p('Synthetic sentence both files share.')",
  "    pathlib.Path(sys.argv[1], name).write_bytes(build_docx(body))",
].join("\n");

function writeEditedFiles(dir) {
  execFileSync(findBackendPython(), ["-c", EDITED_DOCX_PY, dir], { cwd: BACKEND_DIR, stdio: "pipe" });
}

/** 데모 문서 넷과 합성 PDF 하나를 임시 폴더에 쓴다 - 폴더 경로 */
function writeSmokeFiles() {
  const dir = mkdtempSync(join(tmpdir(), "sopa-smoke-docs-"));
  execFileSync(findBackendPython(), ["-m", "scripts.demo_docs", dir], { cwd: BACKEND_DIR, stdio: "pipe" });
  writeFileSync(join(dir, PDF_FILE), "%PDF-1.7\n% SYNTHETIC smoke file, not a real document\n");
  return dir;
}

const listDocuments = async (page, bundleId) => (await (await callApi(page, "GET", `/bundles/${bundleId}/documents`)).json()).documents;

/**
 * 갓 올린 As-is 첫 문서의 본문 줄이 있는 첫 번호 문단을 WI의 Chapter 3 문단으로 보낸다(매핑 저장 API) - 보낸 As-is 문단.
 * Target removed(지우기 · 다시 읽기)와 다시 읽기 확인의 매핑 수가 이 한 행을 본다
 */
async function sendParagraphToChapter3(page, bundleId) {
  const readDocs = async (side) => (await (await callApi(page, "GET", `/bundles/${bundleId}/paragraphs?side=${side}`)).json()).documents;
  const [asis] = await readDocs("asis");
  const wi = (await readDocs("tobe")).find((doc) => doc.doc_no === "WI-QA-0201");
  const source = asis?.paragraphs.find((paragraph) => !paragraph.hidden && paragraph.label !== "" && asis.lines.some((line) => line.paragraph_id === paragraph.id && !line.is_head && !line.hidden));
  const target = wi?.paragraphs.find((paragraph) => paragraph.label === "Chapter 3");
  check("the As-is has a numbered paragraph with lines and the WI has Chapter 3", source !== undefined && target !== undefined, JSON.stringify([source?.label, target?.label]));
  const { revision } = await (await callApi(page, "GET", `/bundles/${bundleId}/mappings`)).json();
  const sent = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
    data: { revision, ops: [{ op: "set", sources: [{ kind: "paragraph", id: source.id }], targets: [{ kind: "paragraph", id: target.id }] }] },
  });
  check("an As-is paragraph is sent to the WI", sent.status() === 200, String(sent.status()));
  return source;
}

/** 문서 줄의 ⋯에서 항목 하나를 누른다 */
async function pickRowMenu(page, documentId, action) {
  await page.locator(`[data-testid="documents-row-${documentId}-more"]`).click();
  await page.locator(`[data-testid="documents-row-${documentId}-${action}"]`).click();
}

export async function run() {
  // 같은 파일을 같은 칸에 한 번 더 올려 거절을 보는 요청만 콘솔 오류에서 뺀다(그 문구는 단계 안에서 본다) - 같은 번호의 문서라 바꾸기가 먼저 같은 파일이라 거절하고(v2.6.14), 이어 업로드가 거절한다
  const sameFileReplace = { method: "POST", path: /^\/api\/documents\/\d+\/replace-preview$/, status: 409, count: 1 };
  const duplicateUpload = { method: "POST", path: /^\/api\/bundles\/\d+\/documents$/, status: 409, count: 1 };
  await runStep("documents: upload both columns, edit the info, refuse a PDF, delete", { expectedFailedRequests: [duplicateUpload, sameFileReplace] }, async ({ page, takeShot }) => {
    let bundleId = null;
    const dir = writeSmokeFiles();
    try {
      const created = await callApi(page, "POST", "/bundles", { data: { title: "SYNTHETIC smoke documents", output_lang: "ko" } });
      bundleId = (await created.json()).id;
      await page.goto(`${BASE}/bundles/${bundleId}`);
      await wait(page, "documents-empty");
      check("both columns have a drop box", (await page.locator('[data-testid="documents-drop-asis"]').count()) === 1 && (await page.locator('[data-testid="documents-drop-tobe"]').count()) === 1);

      // 여러 파일을 한 번에 고른다 - As-is 둘 + PDF 하나, To-be 하나
      await page.locator('[data-testid="documents-file-asis"]').setInputFiles([...ASIS_FILES, PDF_FILE].map((name) => join(dir, name)));
      await page.locator('[data-testid="documents-file-tobe"]').setInputFiles([join(dir, TOBE_FILE)]);
      await page.locator('[data-testid^="documents-upload-"][data-state]').first().waitFor({ timeout: T });
      check("picked files show as rows being processed", (await page.locator('[data-testid^="documents-upload-"][data-state]').count()) > 0);
      await page.waitForFunction(() => document.querySelectorAll('[data-testid^="documents-upload-"][data-state]').length === 0, null, { timeout: UPLOAD_T });

      const docs = await listDocuments(page, bundleId);
      const byName = Object.fromEntries(docs.map((doc) => [doc.file_name, doc]));
      check("the three .docx files are Ready", [...ASIS_FILES, TOBE_FILE].every((name) => byName[name]?.status === "ready"), JSON.stringify(docs.map((doc) => [doc.file_name, doc.status])));
      const asisRows = page.locator('[data-testid="documents-list-asis"] > [data-testid^="documents-row-"]');
      const tobeRows = page.locator('[data-testid="documents-list-tobe"] > [data-testid^="documents-row-"]');
      check("As-is has the two documents and the refused PDF", (await asisRows.count()) === 3, String(await asisRows.count()));
      check("To-be has the WI", (await tobeRows.count()) === 1, String(await tobeRows.count()));
      const pdf = byName[PDF_FILE];
      check("the PDF is Rejected with its reason", pdf?.status === "rejected" && (await getText(page, `documents-row-${pdf.id}-status`)) === "Rejected" && (await getText(page, `documents-row-${pdf.id}-reason`)).includes(".docx"));
      const wi = byName[TOBE_FILE];
      check("number and kind come from the file name, the version from the first page", (await page.locator(`[data-testid="documents-row-${wi.id}-number"]`).inputValue()) === "WI-QA-0201" && (await page.locator(`[data-testid="documents-row-${wi.id}-version"]`).inputValue()) === "1.0" && (await getText(page, `documents-row-${wi.id}-kind`)).includes("WI"));
      const tracked = byName[ASIS_FILES[1]];
      const chip = await getText(page, `documents-row-${tracked.id}-warning-tracked_changes_accepted`);
      check("the tracked-changes file is Ready with its chip", tracked.status === "ready" && chip.includes("Tracked changes accepted") && /\d+ changes/.test(chip), chip);
      check("Ready rows count on the bundle", (await (await callApi(page, "GET", `/bundles/${bundleId}`)).json()).n_asis_docs === 2);
      await takeShot("documents-uploaded.png");

      // 같은 파일을 같은 칸에 다시 올리면 그 줄만 거절된다
      await page.locator('[data-testid="documents-file-tobe"]').setInputFiles([join(dir, TOBE_FILE)]);
      const refused = page.locator('[data-testid^="documents-upload-"][data-state="sendError"]');
      await refused.first().waitFor({ timeout: UPLOAD_T });
      check("the same file on the same side is refused with the duplicate message", (await refused.first().innerText()).includes("This file is already uploaded on this side of the bundle."), await refused.first().innerText());
      await refused.first().locator('[data-testid$="-dismiss"]').click();

      // 정보 고치기 - 제목은 떠나면, 종류는 고르면 저장된다
      const title = page.locator(`[data-testid="documents-row-${wi.id}-title"]`);
      await title.fill("SYNTHETIC smoke title");
      const saved = page.waitForResponse((response) => response.url().endsWith(`/api/documents/${wi.id}`) && response.request().method() === "PATCH");
      await title.press("Enter");
      check("the title is saved", (await saved).ok());
      await page.locator(`[data-testid="documents-row-${wi.id}-kind"]`).click();
      const kindSaved = page.waitForResponse((response) => response.url().endsWith(`/api/documents/${wi.id}`) && response.request().method() === "PATCH");
      await page.locator(`[data-testid="documents-row-${wi.id}-kind-option-SOP"]`).click();
      check("the kind is saved", (await kindSaved).ok());
      await page.reload();
      await wait(page, `documents-row-${wi.id}-title`);
      check("the edits are there after a reload", (await page.locator(`[data-testid="documents-row-${wi.id}-title"]`).inputValue()) === "SYNTHETIC smoke title" && (await getText(page, `documents-row-${wi.id}-kind`)).includes("SOP"));

      // 지우기 - 매핑이 없으면 묻지 않고 지운다
      await page.locator(`[data-testid="documents-row-${pdf.id}-delete"]`).click();
      await page.locator(`[data-testid="documents-row-${pdf.id}"]`).waitFor({ state: "detached", timeout: T });
      check("the deleted row is gone", (await listDocuments(page, bundleId)).every((doc) => doc.id !== pdf.id));
      await takeShot("documents-edited.png");
    } finally {
      rmSync(dir, { recursive: true, force: true });
      if (bundleId !== null) {
        const bundle = await (await callApi(page, "GET", `/bundles/${bundleId}`)).json();
        const deleted = await callApi(page, "DELETE", `/bundles/${bundleId}?revision=${bundle.revision}`);
        check("the smoke bundle is deleted again", deleted.status() === 204, String(deleted.status()));
      }
    }
  });

  await runStep("documents: the seeded bundle shows its demo documents", {}, async ({ page }) => {
    await page.goto(`${BASE}/bundles/${koBundleId}`);
    await wait(page, "documents-board");
    const rows = page.locator('[data-testid^="documents-row-"][data-status="ready"]');
    await rows.first().waitFor({ timeout: T });
    // As-is는 데모 둘(scripts/demo_docs.py)과 번호 묶음 데모 셋(scripts/synthetic_asis.py, N3-R8), To-be는 템플릿 꼴의 합성 WI와 SOP 둘(scripts/synthetic_tobe.py)
    // 공장 · 기기 값(N07)을 보이는 합성 As-is 하나와 둘째 WI(Plant B)를 시드가 이 묶음에만 더해, 하나씩 늘었다(영어 묶음은 그대로)
    check("six As-is and three To-be documents are Ready", (await page.locator('[data-testid="documents-count-asis"]').innerText()).includes("6") && (await page.locator('[data-testid="documents-count-tobe"]').innerText()).includes("3"));
    // 옛 To-be 섹션 나무(GET /tobe)는 v3에서 없어졌다 - 두 쪽이 같은 문단 읽기(GET /paragraphs?side=)로 문서마다 문단을 갖는다.
    // 보이는 문단 수는 시드(scripts/synthetic_tobe.py)를 파서가 읽은 값 그대로 - 파서 규칙이 바뀌어 수가 달라지면 그 까닭을 보고 고친다
    const tobe = (await (await callApi(page, "GET", `/bundles/${koBundleId}/paragraphs?side=tobe`)).json()).documents;
    const shape = JSON.stringify(tobe.map((doc) => [doc.doc_no, doc.paragraphs.filter((paragraph) => !paragraph.hidden).length]));
    check("each To-be document has its seeded number of visible paragraphs", shape === JSON.stringify([["WI-QA-0201", 18], ["SOP-QA-0101", 17], ["WI-QA-0202", 18]]), shape);
    check("one row carries the tracked-changes chip", (await page.locator('[data-testid$="-warning-tracked_changes_accepted"]').count()) === 1);
    check("no empty-bundle notice", (await page.locator('[data-testid="documents-empty"]').count()) === 0);
    // 행 단추는 두 쪽이 같다(lib/document-model listRowActions) - 읽은 문서 줄마다 Original과 ⋯, ⋯에는 덜 쓰는 넷
    for (const side of ["asis", "tobe"]) {
      const ready = await page.locator(`[data-testid="documents-list-${side}"] [data-testid^="documents-row-"][data-status="ready"]`).count();
      const counts = await Promise.all(["more", "original"].map((action) => page.locator(`[data-testid="documents-list-${side}"] [data-testid$="-${action}"]`).count()));
      check(`every Ready ${side} row has Original and ⋯`, ready === (side === "asis" ? 6 : 3) && counts.every((count) => count === ready), JSON.stringify([ready, counts]));
      await page.locator(`[data-testid="documents-list-${side}"] [data-testid$="-more"]`).first().click();
      const items = await page.locator('[role="menuitem"]').evaluateAll((els) => els.map((el) => el.dataset.testid.replace(/^documents-row-\d+-/, "")));
      check(`⋯ of a ${side} row has the four other actions`, items.join(" · ") === "paragraph-excel · reread · replace · delete", items.join(" · "));
      await page.keyboard.press("Escape");
      const excel = await callApi(page, "GET", `/bundles/${koBundleId}/paragraph-excel?side=${side}`);
      check(`the ${side} paragraph Excel of the bundle downloads as an xlsx`, excel.status() === 200 && (excel.headers()["content-disposition"] ?? "").includes("_Paragraphs_"), String(excel.status()));
    }
  });

  // A3(U-f): 행의 Open in Assign이 그 문서를 연 배정 화면으로 간다 - As-is는 첫 문단을 고르고, To-be는 오른쪽 나무를 그 문서로 굴린다. 읽기만 한다
  await runStep("documents: Open in Assign opens Assign on that document - As-is picks its first paragraph, To-be scrolls the right tree", {}, async ({ page, takeShot }) => {
    const readDocs = async (side) => (await (await callApi(page, "GET", `/bundles/${koBundleId}/paragraphs?side=${side}`)).json()).documents;
    const [asisDocs, tobeDocs] = [await readDocs("asis"), await readDocs("tobe")];
    // 첫 문서가 아닌 것을 고른다 - 처음부터 골라져 있거나 보이는 자리가 아닌지 가르기 위해
    const asis = asisDocs.filter((doc) => doc.paragraphs.some((paragraph) => !paragraph.hidden)).at(-1);
    const first = asis?.paragraphs.find((paragraph) => !paragraph.hidden);
    const tobe = tobeDocs.at(-1);
    check("the seeded bundle has an As-is with paragraphs and a To-be", asis !== undefined && tobe !== undefined, JSON.stringify([asisDocs.length, tobeDocs.length]));
    const isInside = (testId, boxId) =>
      page.evaluate(([inner, outer]) => {
        const a = document.querySelector(`[data-testid="${inner}"]`)?.getBoundingClientRect();
        const b = document.querySelector(`[data-testid="${outer}"]`)?.getBoundingClientRect();
        return a !== undefined && b !== undefined && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
      }, [testId, boxId]);

    await page.goto(`${BASE}/bundles/${koBundleId}`);
    await wait(page, `documents-row-${asis.id}-open-assign`);
    check("a Ready row has the file name as a link", (await page.locator(`[data-testid="documents-row-${asis.id}-file-link"]`).count()) === 1);
    await page.locator(`[data-testid="documents-row-${asis.id}-open-assign"]`).click();
    await page.waitForURL((url) => url.pathname === `/bundles/${koBundleId}/assign` && url.searchParams.get("doc") === String(asis.id), { timeout: T });
    await page.locator(`[data-testid="assign-para-${first.id}"][data-cursor]`).waitFor({ timeout: T });
    check("the As-is document's first paragraph is picked", (await page.locator(".asg-para[data-side='asis'][data-cursor]").count()) === 1);
    check("the left column is scrolled to that document", await isInside(`assign-doc-${asis.id}`, "assign-asis-list"));
    await takeShot("documents-open-assign-asis.png");

    await page.goto(`${BASE}/bundles/${koBundleId}`);
    await wait(page, `documents-row-${tobe.id}-open-assign`);
    await page.locator(`[data-testid="documents-row-${tobe.id}-open-assign"]`).click();
    await page.waitForURL((url) => url.pathname === `/bundles/${koBundleId}/assign` && url.searchParams.get("doc") === String(tobe.id), { timeout: T });
    await wait(page, `assign-doc-${tobe.id}`);
    const head = page.locator(`[data-testid="assign-doc-${tobe.id}"]`);
    check("the To-be document is open in the right tree", (await head.getAttribute("data-side")) === "tobe" && (await head.getAttribute("data-folded")) === null);
    check("the right tree is scrolled to that document", await isInside(`assign-doc-${tobe.id}`, "assign-tobe-list"));
    check("no As-is paragraph is picked", (await page.locator(".asg-para[data-side='asis'][data-cursor]").count()) === 0);
    await takeShot("documents-open-assign-tobe.png");
  });

  // A4(U-g): 행의 Original이 올린 파일을 종이 모양으로 창에 연다 - 배정 화면의 원본 칸과 같은 부품이고 따라가지 않는다. 읽기만 한다
  await runStep("documents: Original opens the uploaded file as pages in a window", {}, async ({ page, takeShot }) => {
    // To-be 문서로 본다 - 배정 화면의 원본 칸은 As-is만 연다
    const tobe = (await listDocuments(page, koBundleId)).find((document) => document.side === "tobe" && document.status === "ready");
    check("the seeded bundle has a Ready To-be document", tobe !== undefined);
    await page.goto(`${BASE}/bundles/${koBundleId}`);
    await wait(page, `documents-row-${tobe.id}-original`);
    check("every Ready row has the Original button", (await page.locator('[data-testid^="documents-row-"][data-testid$="-original"]').count()) === (await page.locator('[data-testid^="documents-row-"][data-status="ready"]').count()));
    await page.locator(`[data-testid="documents-row-${tobe.id}-original"]`).click();
    await wait(page, "documents-original-modal");
    // 그리개(docx-preview)를 처음 불러와 그린다 - 개발 서버에서는 오래 걸린다
    await page.locator('[data-testid="documents-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
    const pages = page.locator('[data-testid="documents-original"] section.sopa-ov');
    check("the file is drawn as pages inside the shadow root, with a page chip", (await pages.count()) >= 1 && (await pages.evaluateAll((all) => all.every((one) => one.getRootNode() instanceof ShadowRoot))) && (await page.locator('[data-testid="documents-original-page-chip"]').count()) === 1);
    check("the window names the file and paints nothing", (await getText(page, "documents-original-modal")).includes(tobe.file_name) && (await page.locator('[data-testid="documents-original"] .is-ov-picked').count()) === 0);
    await takeShot("documents-original.png");

    // 머리말은 문서 처음에 한 번 - 화면에서 벗어나면 구석 아이콘에 올려 본다(사용자 요청 2026-12-30)
    const bands = page.locator('[data-testid="documents-original-bands"]');
    check("the header icon stays away while the header is on screen", (await bands.count()) === 0);
    await page.locator('[data-testid="documents-original"] .ov-scroll').evaluate((port) => port.scrollTo(0, port.scrollHeight));
    await bands.waitFor({ timeout: T });
    await bands.hover();
    await wait(page, "documents-original-bands-box");
    const boxText = await page.locator('[data-testid="documents-original-bands-box"]').evaluate((box) => [...box.querySelectorAll("*")].map((el) => el.shadowRoot?.textContent ?? "").join(" "));
    check("pointing at the icon shows the header of the document", boxText.includes("Work Instruction"), boxText.slice(-120));
    await page.keyboard.press("Escape");
    await page.locator('[data-testid="documents-original-modal"]').waitFor({ state: "detached", timeout: T });
    check("Esc closes the window", true);
  });

  // 바꾸기 · 되돌리기는 문서 id를 지킨다 - 그려 둔 옛 파일이 새 이름 아래 다시 보이면 안 된다. 자기 묶음을 만들고 지운다
  await runStep("documents: Original shows the new file after a replace, and the first one after going back", {}, async ({ page, takeShot }) => {
    let bundleId = null;
    const dir = mkdtempSync(join(tmpdir(), "sopa-smoke-edited-"));
    try {
      writeEditedFiles(dir);
      bundleId = (await (await callApi(page, "POST", "/bundles", { data: { title: "SYNTHETIC smoke edited file", output_lang: "en" } })).json()).id;
      await page.goto(`${BASE}/bundles/${bundleId}`);
      await wait(page, "documents-empty");
      await page.locator('[data-testid="documents-file-asis"]').setInputFiles([join(dir, EDITED_FILES[0])]);
      await page.waitForFunction(() => document.querySelectorAll('[data-testid^="documents-upload-"][data-state]').length === 0, null, { timeout: UPLOAD_T });
      const [doc] = await listDocuments(page, bundleId);
      const checkOriginal = async (at, when) => {
        await page.locator(`[data-testid="documents-row-${doc.id}-original"]`).click();
        await page.locator('[data-testid="documents-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
        const text = (await page.locator('[data-testid="documents-original"] section.sopa-ov').allTextContents()).join(" ");
        check(`Original shows the right file ${when}`, text.includes(EDITED_TEXTS[at]) && !text.includes(EDITED_TEXTS[1 - at]), text.slice(0, 200));
        check(`its window names that file ${when}`, (await getText(page, "documents-original-modal")).includes(EDITED_FILES[at]));
        await takeShot(`documents-original-edited-${at}.png`);
        await page.keyboard.press("Escape");
        await page.locator('[data-testid="documents-original-modal"]').waitFor({ state: "detached", timeout: T });
      };
      await checkOriginal(0, "after the upload");

      const chooser = page.waitForEvent("filechooser");
      await pickRowMenu(page, doc.id, "replace");
      await (await chooser).setFiles(join(dir, EDITED_FILES[1]));
      await wait(page, "documents-replace-summary");
      await page.locator('[data-testid="documents-replace-confirm"]').click();
      await page.locator('[data-testid="documents-replace"]').waitFor({ state: "detached", timeout: UPLOAD_T });
      await checkOriginal(1, "after the replace");

      await pickRowMenu(page, doc.id, "revert");
      await wait(page, "documents-revert-body");
      await page.locator('[data-testid="documents-revert-confirm-confirm"]').click();
      await page.locator('[data-testid="documents-revert-confirm"]').waitFor({ state: "detached", timeout: UPLOAD_T });
      await checkOriginal(0, "after going back");
    } finally {
      rmSync(dir, { recursive: true, force: true });
      if (bundleId !== null) {
        const bundle = await (await callApi(page, "GET", `/bundles/${bundleId}`)).json();
        const deleted = await callApi(page, "DELETE", `/bundles/${bundleId}?revision=${bundle.revision}`);
        check("the smoke bundle is deleted again", deleted.status() === 204, String(deleted.status()));
      }
    }
  });

  // 올리는 중에 탭을 닫으려 하면 브라우저가 묻고, 앱 안에서 옮겨 가면 묻지 않고 보내기가 이어진다(v2.6.7). 자기 묶음을 만들고 지운다
  await runStep("documents: closing the tab while files upload asks first, moving inside the app keeps sending", {}, async ({ page }) => {
    let bundleId = null;
    const dir = writeSmokeFiles();
    const dialogs = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.type());
      dialog.dismiss();
    });
    const tryClose = async () => {
      await page.close({ runBeforeUnload: true });
      await page.waitForTimeout(500);
    };
    let release = () => {};
    const gate = new Promise((done) => {
      release = done;
    });
    try {
      const created = await callApi(page, "POST", "/bundles", { data: { title: "SYNTHETIC smoke leave", output_lang: "ko" } });
      bundleId = (await created.json()).id;
      await page.route(`**/api/bundles/${bundleId}/documents`, async (route) => {
        if (route.request().method() === "POST") await gate;
        await route.continue();
      });
      await page.goto(`${BASE}/bundles/${bundleId}`);
      await wait(page, "documents-empty");
      await page.locator('[data-testid="documents-drop-asis"]').click({ position: { x: 4, y: 4 } }); // 브라우저는 사람이 한 번이라도 누른 페이지에서만 묻는다
      await page.locator('[data-testid="documents-file-asis"]').setInputFiles(ASIS_FILES.map((name) => join(dir, name)));
      await page.locator('[data-testid^="documents-upload-"][data-state="sending"]').first().waitFor({ timeout: T });
      await tryClose();
      check("closing the tab while files upload asks first", dialogs.join() === "beforeunload" && !page.isClosed(), dialogs.join());

      await page.locator(`a[href="/bundles/${bundleId}/assign"]`).first().click();
      await page.waitForURL(`**/bundles/${bundleId}/assign`, { timeout: T });
      check("moving inside the app does not ask", dialogs.length === 1, dialogs.join());
      release();
      let ready = 0;
      for (const until = Date.now() + UPLOAD_T; ready < ASIS_FILES.length && Date.now() < until; await page.waitForTimeout(200)) {
        ready = (await listDocuments(page, bundleId)).filter((doc) => doc.status === "ready").length;
      }
      check("every picked file still arrives after moving away", ready === ASIS_FILES.length, String(ready));
    } finally {
      release();
      rmSync(dir, { recursive: true, force: true });
      if (bundleId !== null) {
        const bundle = await (await callApi(page, "GET", `/bundles/${bundleId}`)).json();
        const deleted = await callApi(page, "DELETE", `/bundles/${bundleId}?revision=${bundle.revision}`);
        check("the smoke bundle is deleted again", deleted.status() === 204, String(deleted.status()));
      }
    }
  });

  // 떠난 사이 같은 번호 파일은 기다리고 나머지는 올라간다 - 알림 한 번, 돌아오면 바꾸기 창. 자기 묶음을 만들고 지운다
  await runStep("documents: a same-number file waits while Documents is closed, and the window opens on return", {}, async ({ page, takeShot }) => {
    let bundleId = null;
    const dir = writeSmokeFiles();
    const dialogs = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.type());
      dialog.dismiss();
    });
    let release = () => {};
    const gate = new Promise((done) => {
      release = done;
    });
    try {
      writeEditedFiles(dir);
      bundleId = (await (await callApi(page, "POST", "/bundles", { data: { title: "SYNTHETIC smoke same number", output_lang: "en" } })).json()).id;
      await page.goto(`${BASE}/bundles/${bundleId}`);
      await wait(page, "documents-empty");
      await page.locator('[data-testid="documents-drop-asis"]').click({ position: { x: 4, y: 4 } }); // 브라우저는 사람이 한 번이라도 누른 페이지에서만 묻는다
      await page.locator('[data-testid="documents-file-asis"]').setInputFiles([join(dir, EDITED_FILES[0])]);
      await page.waitForFunction(() => document.querySelectorAll('[data-testid^="documents-upload-"][data-state]').length === 0, null, { timeout: UPLOAD_T });
      const [first] = await listDocuments(page, bundleId);

      await page.route(`**/api/bundles/${bundleId}/documents`, async (route) => {
        if (route.request().method() === "POST") await gate;
        await route.continue();
      });
      await page.locator('[data-testid="documents-file-asis"]').setInputFiles([EDITED_FILES[1], ASIS_FILES[0]].map((name) => join(dir, name)));
      await page.locator('[data-testid^="documents-upload-"][data-state="sending"]').first().waitFor({ timeout: T });
      check("no window opens while a file is uploading", (await page.locator('[data-testid="documents-replace"]').count()) === 0);
      await page.locator(`a[href="/bundles/${bundleId}/assign"]`).first().click();
      await page.waitForURL(`**/bundles/${bundleId}/assign`, { timeout: T });
      const notice = page.locator('[data-testid="toast-info"]', { hasText: "Files not uploaded: 1 - check needed" });
      check("nothing is said while the other file uploads", (await notice.count()) === 0);
      release();
      await notice.waitFor({ timeout: UPLOAD_T });
      await takeShot("documents-upload-left.png");
      const names = (await listDocuments(page, bundleId)).map((doc) => doc.file_name);
      check("the other file arrived and the same-number file did not", names.length === 2 && names.includes(ASIS_FILES[0]) && !names.includes(EDITED_FILES[1]), names.join(", "));
      await page.close({ runBeforeUnload: true });
      await page.waitForTimeout(500);
      check("closing the tab on Assign asks while a file waits", dialogs.join() === "beforeunload" && !page.isClosed(), dialogs.join());

      await notice.locator('[data-testid^="toast-action-"]').click();
      await page.waitForURL(`**/bundles/${bundleId}`, { timeout: T });
      await wait(page, "documents-replace-summary");
      check("the window asks about the file picked before leaving", (await getText(page, "documents-replace-file")).trim() === EDITED_FILES[1] && (await page.locator('[data-testid="documents-replace-new"]').count()) === 1);
      check("its row is still in the column", (await page.locator('[data-testid^="documents-upload-"][data-state="waiting"]').count()) === 1);
      await takeShot("documents-upload-return.png");
      await page.locator('[data-testid="documents-replace-confirm"]').click();
      await page.locator('[data-testid="documents-replace"]').waitFor({ state: "detached", timeout: UPLOAD_T });
      const after = await listDocuments(page, bundleId);
      check("Replace puts the file on the same document", after.length === 2 && after.find((doc) => doc.id === first.id)?.file_name === EDITED_FILES[1], JSON.stringify(after.map((doc) => [doc.id, doc.file_name])));
      check("no row is left", (await page.locator('[data-testid^="documents-upload-"][data-state]').count()) === 0);
    } finally {
      release();
      rmSync(dir, { recursive: true, force: true });
      if (bundleId !== null) {
        const bundle = await (await callApi(page, "GET", `/bundles/${bundleId}`)).json();
        const deleted = await callApi(page, "DELETE", `/bundles/${bundleId}?revision=${bundle.revision}`);
        check("the smoke bundle is deleted again", deleted.status() === 204, String(deleted.status()));
      }
    }
  });

  // N7: To-be는 표에서 공장 칩을 받고, As-is는 제목에서 미리 골라진 채 "확인" 표시가 붙고, 고르면 표시가 사라진다. 자기 묶음을 만들고 지운다
  await runStep("documents: plant chips - the template table, the title guess to confirm, choosing one", {}, async ({ page, takeShot }) => {
    let bundleId = null;
    const dir = writeSmokeFiles();
    try {
      const created = await callApi(page, "POST", "/bundles", { data: { title: "SYNTHETIC smoke plants", output_lang: "ko" } });
      bundleId = (await created.json()).id;
      await page.goto(`${BASE}/bundles/${bundleId}`);
      await wait(page, "documents-empty");
      await page.locator('[data-testid="documents-file-asis"]').setInputFiles([join(dir, PLANT_ASIS_FILE)]);
      await page.locator('[data-testid="documents-file-tobe"]').setInputFiles([join(dir, TOBE_FILE)]);
      await page.waitForFunction(() => document.querySelectorAll('[data-testid^="documents-upload-"][data-state]').length === 0, null, { timeout: UPLOAD_T });
      const docs = await listDocuments(page, bundleId);
      const asis = docs.find((doc) => doc.file_name === PLANT_ASIS_FILE);
      const wi = docs.find((doc) => doc.file_name === TOBE_FILE);
      check("the WI has the Plant A chip read from the template table", wi?.axis?.source === "template" && wi.axis.plants.map((item) => item.name).join() === "Plant A" && (await getText(page, `documents-row-${wi.id}-axis-plants`)).includes("Plant A"), JSON.stringify(wi?.axis));
      check("the table source icon is shown on the WI", (await page.locator(`[data-testid="documents-row-${wi.id}-axis-source"][data-source="template"]`).count()) === 1);
      check("the (PA) As-is has Plant A preselected with the check mark", asis?.axis?.needs_review === true && (await getText(page, `documents-row-${asis.id}-axis-plants`)).includes("Plant A") && (await page.locator(`[data-testid="documents-row-${asis.id}-axis-review"]`).count()) === 1, JSON.stringify(asis?.axis));
      await takeShot("documents-axis-review.png");

      // 고르면 저장되고 표시가 사라진다 - 출처가 사람이 된다
      const saved = page.waitForResponse((response) => response.url().endsWith(`/api/documents/${asis.id}`) && response.request().method() === "PATCH");
      await page.locator(`[data-testid="documents-row-${asis.id}-axis-plants"]`).click();
      const plantB = page.locator(`[data-testid="documents-row-${asis.id}-axis-plants-option-${(await (await callApi(page, "GET", "/axis-values")).json()).values.find((value) => value.name === "Plant B").id}"]`);
      await plantB.click();
      check("choosing a plant is saved", (await saved).ok());
      await page.keyboard.press("Escape");
      await page.locator(`[data-testid="documents-row-${asis.id}-axis-review"]`).waitFor({ state: "detached", timeout: T });
      const after = (await listDocuments(page, bundleId)).find((doc) => doc.id === asis.id);
      check("the mark is gone and a person is the source", after.axis.source === "human" && after.axis.needs_review === false && after.axis.plants.map((item) => item.name).join() === "Plant A,Plant B", JSON.stringify(after.axis));
      await page.reload();
      await wait(page, `documents-row-${asis.id}-axis-plants`);
      check("the choice is there after a reload", (await page.locator(`[data-testid="documents-row-${asis.id}-axis-source"][data-source="human"]`).count()) === 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      if (bundleId !== null) {
        const bundle = await (await callApi(page, "GET", `/bundles/${bundleId}`)).json();
        const deleted = await callApi(page, "DELETE", `/bundles/${bundleId}?revision=${bundle.revision}`);
        check("the smoke bundle is deleted again", deleted.status() === 204, String(deleted.status()));
      }
    }
  });

  // D25: To-be 문서를 지우면 그리로 보냈던 문단이 Assign에서 Target removed(주황)로 남고, 호버에 어느 문서를 언제 누가, 바닥 시트 Match에도 같은 칩.
  // 새로 보내면(여기서는 Deleted) 사라진다. 문단 상태 · 까닭은 서버 값(GET /mappings의 paragraphs[].target_removed)
  await runStep("documents: deleting a To-be document leaves Target removed on its paragraphs in Assign", {}, async ({ page, takeShot }) => {
    let bundleId = null;
    const dir = writeSmokeFiles();
    try {
      const created = await callApi(page, "POST", "/bundles", { data: { title: "SYNTHETIC smoke target removed", output_lang: "ko" } });
      bundleId = (await created.json()).id;
      await page.goto(`${BASE}/bundles/${bundleId}`);
      await wait(page, "documents-empty");
      await page.locator('[data-testid="documents-file-asis"]').setInputFiles([join(dir, ASIS_FILES[0])]);
      await page.locator('[data-testid="documents-file-tobe"]').setInputFiles([join(dir, TOBE_FILE)]);
      await page.waitForFunction(() => document.querySelectorAll('[data-testid^="documents-upload-"][data-state]').length === 0, null, { timeout: UPLOAD_T });
      const wi = (await listDocuments(page, bundleId)).find((doc) => doc.file_name === TOBE_FILE);
      const source = await sendParagraphToChapter3(page, bundleId);
      const readMappings = async () => (await callApi(page, "GET", `/bundles/${bundleId}/mappings`)).json();
      check("the WI is there", wi !== undefined);

      // Documents에서 WI를 지운다 - 매핑이 하나라 몇 개가 함께 지워지는지 먼저 묻는다
      await page.reload();
      await pickRowMenu(page, wi.id, "delete");
      await wait(page, "documents-delete-confirm");
      // 파일 이름(WI-QA-0201)에도 1이 있다 - 수 문구 자체를 본다(en · ko documents.deleteSummary)
      check("the delete dialog counts the one mapping", /(^|\D)1 mappings that point at this document|매핑 1개가/.test(await getText(page, "documents-delete-confirm")), await getText(page, "documents-delete-confirm"));
      await page.locator('[data-testid="documents-delete-confirm-confirm"]').click();
      await page.locator(`[data-testid="documents-row-${wi.id}"]`).waitFor({ state: "detached", timeout: T });
      const removed = (await readMappings()).paragraphs.find((item) => item.id === source.id);
      check("the server sends the reason with the paragraph", removed?.state === "unassigned" && removed.target_removed?.document_name === "WI-QA-0201" && removed.target_removed.actor === "qa.member", JSON.stringify(removed));

      // Assign: 그 문단 줄의 첫 칩이 Target removed(주황), 호버에 어느 문서를 언제 누가
      await page.goto(`${BASE}/bundles/${bundleId}/assign?paragraph=${source.id}`);
      const chip = page.locator(`[data-testid="assign-para-${source.id}-chip"]`);
      await chip.waitFor({ timeout: T });
      check("the paragraph's first chip is Target removed", (await chip.getAttribute("data-tone")) === "targetRemoved" && (await chip.innerText()).includes("Target removed"), String(await chip.getAttribute("data-tone")));
      check("the paragraph is still to do", (await page.locator(`[data-testid="assign-para-${source.id}"]`).getAttribute("data-state")) === "unassigned");
      await chip.hover();
      const tip = page.locator('[data-testid="paper-tip"]');
      await tip.waitFor({ state: "visible", timeout: T });
      check("hovering the chip says which document, when and who", /WI-QA-0201 was removed on \d{4}-\d{2}-\d{2} \d{2}:\d{2} by qa\.member, so this paragraph went back to to-do\./.test(await tip.innerText()), await tip.innerText());
      await takeShot("documents-target-removed.png");

      // 바닥 시트 Match에도 같은 칩
      await page.keyboard.press("m");
      await wait(page, "assign-sheet-match");
      check("Match shows Target removed on the paragraph", (await page.locator(`[data-testid="assign-sheet-match-${source.id}-removed"]`).count()) === 1);
      await page.keyboard.press("Escape");
      await page.locator('[data-testid="assign-sheet"]').waitFor({ state: "detached", timeout: T });

      // 새로 보내면(Deleted) 칩이 사라진다
      await page.locator('[data-testid="assign-do-deleted"]').click();
      await page.locator(`[data-testid="assign-para-${source.id}-chip"][data-tone="deleted"]:not([data-pending])`).waitFor({ timeout: T });
      check("sending the paragraph again clears the mark", (await page.locator(`[data-testid="assign-para-${source.id}-chip"][data-tones*="targetRemoved"]`).count()) === 0);
      check("the server agrees", (await readMappings()).paragraphs.find((item) => item.id === source.id)?.target_removed === null);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      if (bundleId !== null) {
        const bundle = await (await callApi(page, "GET", `/bundles/${bundleId}`)).json();
        const deleted = await callApi(page, "DELETE", `/bundles/${bundleId}?revision=${bundle.revision}`);
        check("the smoke bundle is deleted again", deleted.status() === 204, String(deleted.status()));
      }
    }
  });

  // N05: 옛 꼴 문서를 To-be로 올리면 점수 칩(경고색) · Old format? 칩과 함께 창이 한 번 열리고, Keep as To-be면 To-be로 남고 다시 묻지 않는다
  await runStep("documents: an old-format To-be asks once - Keep as To-be", {}, async ({ page, takeShot }) => {
    let bundleId = null;
    const dir = writeSmokeFiles();
    try {
      const created = await callApi(page, "POST", "/bundles", { data: { title: "SYNTHETIC smoke old format", output_lang: "ko" } });
      bundleId = (await created.json()).id;
      await page.goto(`${BASE}/bundles/${bundleId}`);
      await wait(page, "documents-empty");
      await page.locator('[data-testid="documents-file-tobe"]').setInputFiles([join(dir, OLD_FORMAT_FILE)]);
      await page.locator('[data-testid="documents-side-question"]').waitFor({ timeout: UPLOAD_T });
      const [old] = await listDocuments(page, bundleId);
      check("the old-format To-be scores 20 as an SOP and the server asks", old?.kind === "SOP" && old.template?.score === 20 && old.template.old_format === true && old.ask_side === true, JSON.stringify(old?.template));
      check("the dialog names the score", (await getText(page, "documents-side-question-body")).includes("20"));
      check("the row shows the warning-toned score and the Old format? chip", (await getText(page, `documents-row-${old.id}-template`)) === "Template 20" && (await page.locator(`[data-testid="documents-row-${old.id}-template"].warn`).count()) === 1 && (await getText(page, `documents-row-${old.id}-old-format`)) === "Old format?");
      await takeShot("documents-old-format.png");

      const answered = page.waitForResponse((response) => response.url().endsWith(`/api/documents/${old.id}/side-answer`) && response.request().method() === "POST");
      await page.locator('[data-testid="documents-side-question-keep"]').click();
      check("Keep as To-be is saved", (await answered).ok());
      await page.locator('[data-testid="documents-side-question"]').waitFor({ state: "detached", timeout: T });
      const kept = (await listDocuments(page, bundleId)).find((doc) => doc.id === old.id);
      check("the document stays To-be and is not asked again", kept?.side === "tobe" && kept.ask_side === false, JSON.stringify([kept?.side, kept?.ask_side]));
      await page.reload();
      await wait(page, `documents-row-${old.id}-template`);
      check("no dialog after a reload", (await page.locator('[data-testid="documents-side-question"]').count()) === 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      if (bundleId !== null) {
        const bundle = await (await callApi(page, "GET", `/bundles/${bundleId}`)).json();
        const deleted = await callApi(page, "DELETE", `/bundles/${bundleId}?revision=${bundle.revision}`);
        check("the smoke bundle is deleted again", deleted.status() === 204, String(deleted.status()));
      }
    }
  });
  // 다시 읽기는 두 쪽이 같다(v3 스텝 6) - 행의 Re-read가 남고 지워질 수(GET /documents/{id}/reread-impact)를 확인 창에 보이고, 확인하면 저장된
  // 추출로 줄 · 문단을 새로 짓는다. 똑같이 나온 문단의 매핑은 남고(사용자 결정 2026-12-23), 손으로 나눈 문단의 매핑과 문단 조작은 지워진다 -
  // 그리로 보냈던 As-is 문단은 Target removed로 돌아온다
  await runStep("documents: Re-read on either side shows what stays and what goes, then rebuilds the document", {}, async ({ page, takeShot }) => {
    let bundleId = null;
    const dir = writeSmokeFiles();
    try {
      const created = await callApi(page, "POST", "/bundles", { data: { title: "SYNTHETIC smoke re-read", output_lang: "ko" } });
      bundleId = (await created.json()).id;
      await page.goto(`${BASE}/bundles/${bundleId}`);
      await wait(page, "documents-empty");
      await page.locator('[data-testid="documents-file-asis"]').setInputFiles([join(dir, ASIS_FILES[0])]);
      await page.locator('[data-testid="documents-file-tobe"]').setInputFiles([join(dir, TOBE_FILE)]);
      await page.waitForFunction(() => document.querySelectorAll('[data-testid^="documents-upload-"][data-state]').length === 0, null, { timeout: UPLOAD_T });
      const docs = await listDocuments(page, bundleId);
      const asisDoc = docs.find((doc) => doc.file_name === ASIS_FILES[0]);
      const wi = docs.find((doc) => doc.file_name === TOBE_FILE);
      check("both documents are Ready", asisDoc?.status === "ready" && wi?.status === "ready", JSON.stringify(docs.map((doc) => [doc.file_name, doc.status])));

      // 매핑 둘 - As-is 문단 → WI Chapter 3(다시 읽어도 똑같이 나온다), 다른 As-is 문단 → 손으로 나눈 WI 문단(조작 하나, 다시 읽으면 합쳐진다)
      const source = await sendParagraphToChapter3(page, bundleId);
      const tobe = await (await callApi(page, "GET", `/bundles/${bundleId}/paragraphs?side=tobe`)).json();
      const shownOf = (id) => tobe.documents[0].lines.filter((line) => line.paragraph_id === id && !line.hidden);
      const host = tobe.documents[0].paragraphs.find((item) => item.label !== "Chapter 3" && shownOf(item.id).length >= 3);
      const cutAt = shownOf(host.id).at(-1);
      const cut = await callApi(page, "POST", `/bundles/${bundleId}/paragraph-edits`, {
        data: { op: "new_paragraph", document_id: wi.id, line_ids: [cutAt.id], base_revision: tobe.revision, confirm: true },
      });
      const cutBody = await cut.json();
      check("the paragraph edit (one WI line split off) is saved", cut.status() === 200 && cutBody.applied === true && cutBody.edits === 1, JSON.stringify(cutBody));
      const made = (await (await callApi(page, "GET", `/bundles/${bundleId}/paragraphs?side=tobe`)).json()).documents[0].lines.find((line) => line.id === cutAt.id).paragraph_id;
      const asisSide = await (await callApi(page, "GET", `/bundles/${bundleId}/paragraphs?side=asis`)).json();
      const other = asisSide.documents[0].paragraphs.find((item) => item.id !== source.id && !item.hidden && asisSide.documents[0].lines.some((line) => line.paragraph_id === item.id && line.is_content));
      const sent = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
        data: { revision: asisSide.revision, ops: [{ op: "set", sources: [{ kind: "paragraph", id: other.id }], targets: [{ kind: "paragraph", id: made }] }] },
      });
      check("another As-is paragraph is sent to the split-off WI paragraph", sent.status() === 200, String(sent.status()));
      const readCounts = async () => Promise.all(["kept", "mappings", "edits"].map(async (key) => (await getText(page, `documents-reread-${key}`)).trim()));

      // As-is 행: 매핑 둘이 다 남는다고 보이고, 닫으면 아무것도 바뀌지 않는다
      await page.reload();
      await pickRowMenu(page, asisDoc.id, "reread");
      await wait(page, "documents-reread-kept");
      const asisCounts = await readCounts();
      check("the As-is confirm keeps both mappings", asisCounts.join(" · ") === "Mappings kept: 2 · Mappings removed: 0 · Paragraph edits removed: 0", asisCounts.join(" · "));
      await page.locator('[data-testid="documents-reread-confirm-cancel"]').click();
      await page.locator('[data-testid="documents-reread-confirm"]').waitFor({ state: "detached", timeout: T });

      // To-be 행: 남는 매핑 1 · 지울 매핑 1 · 조작 1 - 확인하면 다시 읽는다
      await pickRowMenu(page, wi.id, "reread");
      await wait(page, "documents-reread-kept");
      const tobeCounts = await readCounts();
      check("the To-be confirm keeps one mapping and removes one with the edit", tobeCounts.join(" · ") === "Mappings kept: 1 · Mappings removed: 1 · Paragraph edits removed: 1", tobeCounts.join(" · "));
      await takeShot("documents-reread.png");
      const applied = page.waitForResponse((response) => response.url().endsWith(`/api/documents/${wi.id}/reread`) && response.request().method() === "POST");
      await page.locator('[data-testid="documents-reread-confirm-confirm"]').click();
      const result = await (await applied).json();
      check("Re-read does what the confirm said", result.mappings_kept === 1 && result.mappings_removed === 1 && result.edits_removed === 1, JSON.stringify(result));
      await page.locator('[data-testid="documents-reread-confirm"]').waitFor({ state: "detached", timeout: T });
      const rebuilt = (await (await callApi(page, "GET", `/bundles/${bundleId}/paragraphs?side=tobe`)).json()).documents[0];
      check("the split-off line is back in one paragraph", !rebuilt.paragraphs.some((item) => item.id === made) && rebuilt.paragraphs.length === tobe.documents[0].paragraphs.length, String(rebuilt.paragraphs.length));
      const after = (await (await callApi(page, "GET", `/bundles/${bundleId}/mappings`)).json()).paragraphs;
      const [kept, back] = [source.id, other.id].map((id) => after.find((item) => item.id === id));
      check("the paragraph sent to Chapter 3 is still sent", kept?.state === "assigned" && kept.target_removed === null, JSON.stringify(kept));
      check("the other As-is paragraph went back to to-do with Target removed", back?.state === "unassigned" && back.target_removed?.document_name === "WI-QA-0201", JSON.stringify(back));
    } finally {
      rmSync(dir, { recursive: true, force: true });
      if (bundleId !== null) {
        const bundle = await (await callApi(page, "GET", `/bundles/${bundleId}`)).json();
        const deleted = await callApi(page, "DELETE", `/bundles/${bundleId}?revision=${bundle.revision}`);
        check("the smoke bundle is deleted again", deleted.status() === 204, String(deleted.status()));
      }
    }
  });
  await runStep(
    "documents: a shape flowchart shows as a simplified picture and a failed one as a box with Download original",
    { expectedFailedRequests: [{ method: "GET", path: /^\/api\/documents\/\d+\/drawings\/\d+\.png$/, status: 404, count: 1 }] },
    async ({ page, takeShot }) => {
      let bundleId = null;
      const dir = mkdtempSync(join(tmpdir(), "sopa-smoke-flow-"));
      try {
        // 도형 캔버스 흐름도 둘(본문 · 표 칸, 묶음 꼴) - 합성 XML 부품(backend tests/docx_factory.py)으로 쓴다
        const file = join(dir, FLOW_FILE);
        execFileSync(findBackendPython(), ["-c", FLOW_DOCX_PY, file], { cwd: BACKEND_DIR, stdio: "pipe" });
        bundleId = (await (await callApi(page, "POST", "/bundles", { data: { title: "SYNTHETIC smoke flowchart", output_lang: "en" } })).json()).id;
        await page.goto(`${BASE}/bundles/${bundleId}`);
        await wait(page, "documents-empty");
        await page.locator('[data-testid="documents-file-asis"]').setInputFiles([file]);
        await page.waitForFunction(() => document.querySelectorAll('[data-testid^="documents-upload-"][data-state]').length === 0, null, { timeout: UPLOAD_T });
        const [doc] = await listDocuments(page, bundleId);
        const drawings = await (await callApi(page, "GET", `/documents/${doc.id}/drawings`)).json();
        check("the server lists both shape drawings with their paragraph", drawings.length === 2 && drawings.every((row) => row.xml_path.startsWith("document/body/")), JSON.stringify(drawings));
        const [shown, failing] = drawings;
        // 둘째 그림은 못 그린 것으로 - 서버가 404를 낸 때의 상자를 본다
        await page.route(`**/api/documents/${doc.id}/drawings/${failing.key}.png`, (route) =>
          route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: { code: "drawing_not_found" } }) }),
        );
        await page.locator(`[data-testid="documents-row-${doc.id}-original"]`).click();
        await page.locator(`[data-testid="original-drawing-${shown.key}"][data-state="ready"]`).waitFor({ timeout: ORIGINAL_T });
        const size = await page.locator(`[data-testid="original-drawing-${shown.key}"] img`).evaluate((img) => [img.naturalWidth, img.complete]);
        check("the flowchart is a drawn PNG", size[0] > 0 && size[1] === true, JSON.stringify(size));
        // 꼬리표 설명은 판의 맡겨 두는 툴팁 - 키보드 초점으로 띄운다(그림자 뿌리 안 요소)
        await page.locator(`[data-testid="original-drawing-${shown.key}-tag"]`).focus();
        await wait(page, "paper-tip");
        check("the Simplified tag explains itself", (await getText(page, "paper-tip")).includes("Redrawn from the shapes"));
        await page.locator(`[data-testid="original-drawing-${failing.key}"][data-state="failed"]`).waitFor({ timeout: T });
        check("a drawing the server cannot draw is a box with Download original", (await page.locator(`[data-testid="original-drawing-${failing.key}-download"]`).count()) === 1);
        await takeShot("documents-flowchart.png");
      } finally {
        rmSync(dir, { recursive: true, force: true });
        if (bundleId !== null) {
          const bundle = await (await callApi(page, "GET", `/bundles/${bundleId}`)).json();
          const deleted = await callApi(page, "DELETE", `/bundles/${bundleId}?revision=${bundle.revision}`);
          check("the smoke bundle is deleted again", deleted.status() === 204, String(deleted.status()));
        }
      }
    },
  );
}
