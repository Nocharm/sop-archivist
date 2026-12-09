// Smoke steps for the Documents step: upload to both columns, Ready rows, editing the info, refusing a PDF, deleting, opening a document in Assign,
// opening the original file of a row as pages in a window, deleting a To-be document that a group went to (Target removed in Assign),
// re-reading a To-be document from its stored extraction (scope 1 B4), a shape flowchart drawn by the server as a simplified PNG (scope 1 H).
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

/** 데모 문서 넷과 합성 PDF 하나를 임시 폴더에 쓴다 - 폴더 경로 */
function writeSmokeFiles() {
  const dir = mkdtempSync(join(tmpdir(), "sopa-smoke-docs-"));
  execFileSync(findBackendPython(), ["-m", "scripts.demo_docs", dir], { cwd: BACKEND_DIR, stdio: "pipe" });
  writeFileSync(join(dir, PDF_FILE), "%PDF-1.7\n% SYNTHETIC smoke file, not a real document\n");
  return dir;
}

const listDocuments = async (page, bundleId) => (await (await callApi(page, "GET", `/bundles/${bundleId}/documents`)).json()).documents;

export async function run() {
  // 같은 파일을 같은 칸에 한 번 더 올려 거절을 보는 요청 하나만 콘솔 오류에서 뺀다(그 문구는 단계 안에서 본다)
  const duplicateUpload = { method: "POST", path: /^\/api\/bundles\/\d+\/documents$/, status: 409, count: 1 };
  await runStep("documents: upload both columns, edit the info, refuse a PDF, delete", { expectedFailedRequests: [duplicateUpload] }, async ({ page, takeShot }) => {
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
    const tree = (await (await callApi(page, "GET", `/bundles/${koBundleId}/tobe`)).json()).documents;
    check("each To-be document has its section tree", JSON.stringify(tree.map((doc) => [doc.doc_no, doc.nodes.length])) === JSON.stringify([["WI-QA-0201", 18], ["SOP-QA-0101", 16], ["WI-QA-0202", 18]]), JSON.stringify(tree.map((doc) => [doc.doc_no, doc.nodes.length])));
    check("one row carries the tracked-changes chip", (await page.locator('[data-testid$="-warning-tracked_changes_accepted"]').count()) === 1);
    check("no empty-bundle notice", (await page.locator('[data-testid="documents-empty"]').count()) === 0);
    // 문단 Excel 받기(N16-R9)는 읽은 As-is 문서 줄에만 있다
    check("each As-is row has the Paragraph Excel button and no To-be row does", (await page.locator('[data-testid="documents-list-asis"] [data-testid$="-paragraph-excel"]').count()) === 6 && (await page.locator('[data-testid="documents-list-tobe"] [data-testid$="-paragraph-excel"]').count()) === 0);
    const excel = await callApi(page, "GET", `/bundles/${koBundleId}/asis/paragraph-excel`);
    check("the paragraph Excel of the bundle downloads as an xlsx", excel.status() === 200 && (excel.headers()["content-disposition"] ?? "").includes("_Paragraphs_"), String(excel.status()));
  });

  // A3(U-f): 행의 Open in Assign이 그 문서를 연 배정 화면으로 간다 - As-is는 첫 묶음을 고르고, To-be는 오른쪽 나무를 그 문서로 굴린다. 읽기만 한다
  await runStep("documents: Open in Assign opens Assign on that document - As-is picks its first group, To-be scrolls the right tree", {}, async ({ page, takeShot }) => {
    const asisDocs = (await (await callApi(page, "GET", `/bundles/${koBundleId}/asis`)).json()).documents;
    const tobeDocs = (await (await callApi(page, "GET", `/bundles/${koBundleId}/tobe`)).json()).documents;
    // 첫 문서가 아닌 것을 고른다 - 처음부터 골라져 있거나 보이는 자리가 아닌지 가르기 위해
    const asis = asisDocs.filter((doc) => doc.groups.length > 0).at(-1);
    const tobe = tobeDocs.at(-1);
    check("the seeded bundle has an As-is with groups and a To-be", asis !== undefined && tobe !== undefined, JSON.stringify([asisDocs.length, tobeDocs.length]));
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
    await page.locator(`[data-testid="assign-group-${asis.groups[0].id}"][data-cursor]`).waitFor({ timeout: T });
    check("the As-is document's first group is picked", (await page.locator('[data-testid^="assign-group-"][data-cursor]').count()) === 1);
    check("the left column is scrolled to that document", await isInside(`assign-doc-${asis.id}`, "assign-asis-list"));
    await takeShot("documents-open-assign-asis.png");

    await page.goto(`${BASE}/bundles/${koBundleId}`);
    await wait(page, `documents-row-${tobe.id}-open-assign`);
    await page.locator(`[data-testid="documents-row-${tobe.id}-open-assign"]`).click();
    await page.waitForURL((url) => url.pathname === `/bundles/${koBundleId}/assign` && url.searchParams.get("doc") === String(tobe.id), { timeout: T });
    await wait(page, `assign-tobe-doc-${tobe.id}`);
    check("the To-be document is open in the right tree", (await page.locator(`[data-testid="assign-tobe-doc-${tobe.id}"]`).getAttribute("aria-expanded")) === "true");
    check("the right tree is scrolled to that document", await isInside(`assign-tobe-doc-${tobe.id}`, "assign-tobe-list"));
    check("no As-is group is picked", (await page.locator('[data-testid^="assign-group-"][data-cursor]').count()) === 0);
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
    await page.keyboard.press("Escape");
    await page.locator('[data-testid="documents-original-modal"]').waitFor({ state: "detached", timeout: T });
    check("Esc closes the window", true);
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

  // D25: To-be 문서를 지우면 그리로 보냈던 묶음이 Assign에서 Target removed(주황)로 남고, 호버에 어느 문서를 언제 누가, 바닥 시트 Match에도 같은 칩.
  // 새로 보내면(여기서는 Deleted) 사라진다. 묶음 상태 · 까닭은 서버 값(GET /mappings의 groups[].target_removed)
  await runStep("documents: deleting a To-be document leaves Target removed on its groups in Assign", {}, async ({ page, takeShot }) => {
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
      const asis = (await (await callApi(page, "GET", `/bundles/${bundleId}/asis`)).json()).documents[0];
      const group = asis.groups.find((item) => item.n_content_lines > 0);
      const node = (await (await callApi(page, "GET", `/bundles/${bundleId}/tobe`)).json()).documents[0].nodes.find((item) => item.path === "ch3");
      const readMappings = async () => (await callApi(page, "GET", `/bundles/${bundleId}/mappings`)).json();
      const sent = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
        data: { revision: (await readMappings()).revision, ops: [{ op: "set", sources: [{ kind: "group", id: group.id }], targets: [{ kind: "node", node_id: node.id }] }] },
      });
      check("a group is sent to the WI", sent.status() === 200 && wi !== undefined, String(sent.status()));

      // Documents에서 WI를 지운다 - 매핑이 하나라 몇 개가 함께 지워지는지 먼저 묻는다
      await page.reload();
      await page.locator(`[data-testid="documents-row-${wi.id}-delete"]`).click();
      await wait(page, "documents-delete-confirm");
      // 파일 이름(WI-QA-0201)에도 1이 있다 - 수 문구 자체를 본다(en · ko documents.deleteSummary)
      check("the delete dialog counts the one mapping", /(^|\D)1 mappings that point at this document|매핑 1개가/.test(await getText(page, "documents-delete-confirm")), await getText(page, "documents-delete-confirm"));
      await page.locator('[data-testid="documents-delete-confirm-confirm"]').click();
      await page.locator(`[data-testid="documents-row-${wi.id}"]`).waitFor({ state: "detached", timeout: T });
      const removed = (await readMappings()).groups.find((item) => item.id === group.id);
      check("the server sends the reason with the group", removed?.state === "unassigned" && removed.target_removed?.document_name === "WI-QA-0201" && removed.target_removed.actor === "qa.member", JSON.stringify(removed));

      // Assign: 그 묶음 줄의 첫 칩이 Target removed(주황), 호버에 어느 문서를 언제 누가
      await page.goto(`${BASE}/bundles/${bundleId}/assign?group=${group.id}`);
      const chip = page.locator(`[data-testid="assign-group-${group.id}-chip"]`);
      await chip.waitFor({ timeout: T });
      check("the group's first chip is Target removed", (await chip.getAttribute("data-tone")) === "targetRemoved" && (await chip.innerText()).includes("Target removed"), String(await chip.getAttribute("data-tone")));
      check("the group is still to do", (await page.locator(`[data-testid="assign-group-${group.id}"]`).getAttribute("data-state")) === "unassigned");
      await chip.hover();
      const tip = page.locator('[data-testid="paper-tip"]');
      await tip.waitFor({ state: "visible", timeout: T });
      check("hovering the chip says which document, when and who", /WI-QA-0201 was removed on \d{4}-\d{2}-\d{2} \d{2}:\d{2} by qa\.member, so this group went back to to-do\./.test(await tip.innerText()), await tip.innerText());
      await takeShot("documents-target-removed.png");

      // 바닥 시트 Match에도 같은 칩
      await page.keyboard.press("m");
      await wait(page, "assign-sheet-match");
      check("Match shows Target removed on the group", (await page.locator(`[data-testid="assign-sheet-match-${group.id}-removed"]`).count()) === 1);
      await page.keyboard.press("Escape");
      await page.locator('[data-testid="assign-sheet"]').waitFor({ state: "detached", timeout: T });

      // 새로 보내면(Deleted) 칩이 사라진다
      await page.locator('[data-testid="assign-do-deleted"]').click();
      await page.locator(`[data-testid="assign-group-${group.id}-chip"][data-tone="deleted"]:not([data-pending])`).waitFor({ timeout: T });
      check("sending the group again clears the mark", (await page.locator(`[data-testid="assign-group-${group.id}-chip"][data-tones*="targetRemoved"]`).count()) === 0);
      check("the server agrees", (await readMappings()).groups.find((item) => item.id === group.id)?.target_removed === null);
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
  await runStep("documents: Re-read rebuilds a To-be tree from the stored extraction and drops structure edits", {}, async ({ page, takeShot }) => {
    let bundleId = null;
    const dir = writeSmokeFiles();
    try {
      const created = await callApi(page, "POST", "/bundles", { data: { title: "SYNTHETIC smoke re-read", output_lang: "ko" } });
      bundleId = (await created.json()).id;
      await page.goto(`${BASE}/bundles/${bundleId}`);
      await wait(page, "documents-empty");
      await page.locator('[data-testid="documents-file-tobe"]').setInputFiles([join(dir, TOBE_FILE)]);
      await page.waitForFunction(() => document.querySelectorAll('[data-testid^="documents-upload-"][data-state]').length === 0, null, { timeout: UPLOAD_T });
      const [wi] = await listDocuments(page, bundleId);
      check("the WI is Ready", wi?.status === "ready", JSON.stringify(wi?.status));

      // 막 올린 문서는 지금 규칙으로 지었다 - 바뀌는 것이 없다
      await page.locator(`[data-testid="documents-row-${wi.id}-reread"]`).click();
      await wait(page, "documents-reread-nochange");
      check("a fresh upload has nothing to re-read and no Re-read button", (await page.locator('[data-testid="documents-reread-apply"]').count()) === 0);
      await page.locator('[data-testid="documents-reread-dismiss"]').click();
      await page.locator('[data-testid="documents-reread"]').waitFor({ state: "detached", timeout: T });

      // 구조 고침 하나(제목 고치기)를 API로 - 다시 읽기는 이것을 지우고 문서의 제목으로 되돌린다
      const tree = await (await callApi(page, "GET", `/bundles/${bundleId}/tobe`)).json();
      const section = tree.documents[0].nodes.find((node) => node.is_section && node.level !== "part" && node.title);
      const bundle = await (await callApi(page, "GET", `/bundles/${bundleId}`)).json();
      const edited = await callApi(page, "POST", `/bundles/${bundleId}/tobe/edits`, {
        data: { revision: bundle.revision, document_id: wi.id, base_edit_id: null, op: "relabel", node_id: section.id, title_ko: "SYNTHETIC 고친 제목" },
      });
      check("the structure edit is saved", edited.ok(), String(edited.status()));
      await page.reload();
      await page.locator(`[data-testid="documents-row-${wi.id}-reread"]`).click();
      await wait(page, "documents-reread-picture");
      check("the picture shows the edited section as changed", (await page.locator('[data-testid="documents-reread-row-0"]').getAttribute("data-change")) === "changed" && (await getText(page, "documents-reread-row-0-before")).includes("SYNTHETIC 고친 제목"));
      check("the counts show one structure edit removed and no mapping lost", (await getText(page, "documents-reread-count-edits")) === "1" && (await getText(page, "documents-reread-count-removed")) === "0");
      await takeShot("documents-reread.png");

      const applied = page.waitForResponse((response) => response.url().endsWith(`/api/documents/${wi.id}/tobe-reread`) && response.request().method() === "POST" && response.request().postDataJSON()?.apply === true);
      await page.locator('[data-testid="documents-reread-apply"]').click();
      check("Re-read is saved", (await applied).ok());
      await page.locator('[data-testid="documents-reread"]').waitFor({ state: "detached", timeout: T });
      const after = await (await callApi(page, "GET", `/bundles/${bundleId}/tobe`)).json();
      const back = after.documents[0].nodes.find((node) => node.id === section.id);
      check("the section keeps its id, gets the document's title back and the edit is gone", back?.title === section.title && after.documents[0].last_edit === null, JSON.stringify([back?.title, after.documents[0].last_edit]));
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
