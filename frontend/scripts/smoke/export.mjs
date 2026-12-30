// Smoke steps for the Export step: the remaining-items list (Go opens Assign on that group, then back; changed rows without a justification read
// "No justification" - 2026-12-06), the three sheet tabs of the preview (the Change summary cell draws the server's pieces in colour), and Download Excel (the file is opened with openpyxl to read its sheet names and header row).
// Run through ../pw-smoke-sop.mjs (ONLY="export:"). Uses the English seed bundle and its demo mappings as they are - reading the preview and
// downloading do not bump the bundle revision (the download only adds a bundle_events line), so the seed fingerprint stays.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BASE, T, callApi, check, enBundleId, findBackendPython, getText, runStep, wait } from "./common.mjs";

const R_HEADERS = ["SOP No.", "Ver.", "Step No.", "Simple Description", "Doc No.", "Title", "Step No.", "Change summary", "Justification"];
const FILE_NAME = /^Restructuring_\d{8}-\d{4}_(.+)\.xlsx$/;
// 받은 xlsx를 읽는다 - 시트마다 앞 40줄(JSON 한 줄)
const READ_XLSX = [
  "import json, sys",
  "from openpyxl import load_workbook",
  "book = load_workbook(sys.argv[1], read_only=True)",
  "print(json.dumps({name: [[cell.value for cell in row] for row in book[name].iter_rows(max_row=40)] for name in book.sheetnames}))",
].join("\n");

const json = async (response) => response.json();
const readHeaders = async (page, sheet) => page.locator(`[data-testid="export-${sheet}-headers"] th`).allInnerTexts();

async function openExport(page) {
  await page.goto(`${BASE}/bundles/${enBundleId}/export`);
  await wait(page, "export-board");
}

/** 남은 일 목록은 접혀 있다(가독성 검토 Q7) - 맨 위 줄의 "Show the list"로 편다 */
async function openRemainingList(page) {
  await page.locator('[data-testid="export-remaining-toggle"]').click();
  await page.locator('[data-testid="export-remaining-toggle"][aria-expanded="true"]').waitFor({ timeout: T });
}

export async function run() {
  await runStep("export: remaining items and Go to the group", {}, async ({ page, takeShot }) => {
    const preview = await json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`));
    const unassigned = preview.unresolved.find((item) => item.key === "unassignedParagraphs");
    await openExport(page);
    const row = page.locator('[data-testid="export-remaining-kind-unassignedParagraphs"]');
    check("the seed bundle has unassigned groups left", unassigned.count > 0 && Number(await row.getAttribute("data-count")) === unassigned.count, JSON.stringify(unassigned));
    check("remaining items do not block the download", await page.locator('[data-testid="export-download"]').isEnabled());
    check("the remaining count is in the card headline", (await getText(page, "export-remaining-hint")).includes(String(preview.remaining)), await getText(page, "export-remaining-hint"));
    check("the remaining list starts folded", (await page.locator('[data-testid="export-remaining"]').count()) === 0);
    const top = await page.locator('[data-testid="export-top"]').boundingBox();
    const sheetBox = await page.locator('[data-testid="export-restructuring-sheet"]').boundingBox();
    check("Download sits on the top line, above the sheet and inside the first screen", top !== null && sheetBox !== null && (await page.locator('[data-testid="export-top"] [data-testid="export-download"]').count()) === 1 && top.y + top.height <= sheetBox.y + 1 && top.y + top.height <= 300, JSON.stringify(top));
    await openRemainingList(page);
    check("items with nothing left fold into one ✓ line", (await page.locator('[data-testid="export-unresolved-done"]').count()) === 1);
    await takeShot("export-remaining.png");

    const groupId = Number(new URL(unassigned.href, BASE).searchParams.get("paragraph"));
    check("the first unassigned group is the first row's group", unassigned.paragraphs[0].paragraph_id === groupId, JSON.stringify(unassigned.paragraphs[0]));
    await page.locator(`[data-testid="export-remaining-go-${groupId}"]`).click();
    await page.waitForURL((url) => url.pathname === `/bundles/${enBundleId}/assign` && url.searchParams.get("paragraph") === String(groupId), { timeout: T });
    await wait(page, "assign-board");
    await page.locator(`[data-testid="assign-para-${groupId}"][data-cursor]`).waitFor({ timeout: T });
    check("Go opens Assign with that group picked", true);
    // 미배정 묶음은 칩을 그리지 않는다(D7, 사용자 결정 2026-12-05) - 줄의 서버 상태로 본다
    check("the picked group is unassigned", (await page.locator(`[data-testid="assign-para-${groupId}"]`).getAttribute("data-state")) === "unassigned" && (await page.locator(`[data-testid="assign-para-${groupId}-chip"]`).count()) === 0);

    // 배지(이름 없는 아이콘 · 공장 미지정)가 있으면 단계 띠 Export는 메뉴를 연다 - Open Export로 간다(사용자 요청 2026-12-11)
    await page.locator('[data-testid="stage-nav-export"]').click();
    if ((await page.locator('[data-testid="stage-nav-export-badge"]').count()) > 0) await page.locator('[data-testid="stage-nav-export-menu-open"]').click();
    await page.waitForURL((url) => url.pathname === `/bundles/${enBundleId}/export`, { timeout: T });
    await wait(page, "export-board");
    check("Export in the stage strip comes back", true);
  });

  await runStep("export: remaining rows are Tree rows", {}, async ({ page, takeShot }) => {
    const preview = await json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`));
    const withGroups = preview.unresolved.filter((item) => !item.notice && item.paragraphs.length > 0);
    const wanted = new Set(withGroups.flatMap((item) => item.paragraphs.map((paragraph) => paragraph.paragraph_id)));
    await openExport(page);
    await openRemainingList(page);
    check("one Tree row per remaining group", (await page.locator('[data-testid^="export-remaining-row-"].tree-row').count()) === wanted.size, `${wanted.size} groups`);
    check("the rows sit in two columns", (await page.locator(".exp-remain-col").count()) === 2);
    const noJustification = preview.unresolved.find((item) => item.key === "changedNoJustification" && item.paragraphs.length > 0);
    if (noJustification !== undefined) {
      const id = noJustification.paragraphs[0].paragraph_id;
      check("a No justification group has the chip", ((await page.locator(`[data-testid="export-remaining-row-${id}-chip"]`).getAttribute("data-tones")) ?? "").includes("noJustification"));
    }
    // 바뀐 행인데 빈 글은 칸마다 따로 센다(Change summary · 사유, 사용자 결정 2026-12-11) - 수가 있으면 머리 줄, 0이면 ✓ 줄에 같은 이름으로 선다
    for (const [key, label] of [["changedNoJustification", "Changed rows with no justification"], ["changedNoSummary", "Changed rows with no Change summary"]]) {
      const item = preview.unresolved.find((entry) => entry.key === key);
      // 맨 위 칩은 짧은 이름이고 긴 이름은 툴팁 - 수가 있으면 칩의 툴팁(aria), 0이면 ✓ 줄에서 본다
      const line = item !== undefined && item.count > 0 ? `[data-testid="export-remaining-kind-${key}"]` : '[data-testid="export-unresolved-done"]';
      if (item !== undefined && item.count > 0) await page.locator(line).hover(); // 카드 - 긴 이름은 툴팁
      const text = item === undefined ? "" : item.count > 0 ? await page.locator(".tip").last().innerText({ timeout: T }) : await page.locator(line).innerText();
      check(`the remaining list names: ${label}`, text.includes(label), text);
    }
    // Download는 맨 위 줄로 갔다(Q7) - 띠에는 탭 · 범례 · 안내
    const strip = await page.locator(".exp-sheet-strip").boundingBox();
    const tab = await page.locator('[data-testid="export-tab-restructuring"]').boundingBox();
    const legend = await page.locator('[data-testid="export-legend"]').boundingBox();
    const table = await page.locator('[data-testid="export-restructuring-sheet"]').boundingBox();
    // 범례는 행 묶기 · Title 단추에 자리를 내주고 표 바로 아래로 갔다(2026-12-30) - 단추들은 한 줄에 선다
    const controls = await page.locator(".exp-sheet-strip button:visible").evaluateAll((items) => items.map((item) => { const box = item.getBoundingClientRect(); return box.top + box.height / 2; }));
    check("tabs and buttons sit in one line above the table, the legend right below it", strip !== null && tab !== null && legend !== null && table !== null && tab.y >= strip.y - 1 && strip.y + strip.height <= table.y + 1 && legend.y >= table.y + table.height - 1 && Math.max(...controls) - Math.min(...controls) <= 8, JSON.stringify({ controls, legend, table }));
    check("the legend explains the faint cells", (await getText(page, "export-legend")).length > 0);
    check("the page does not scroll sideways", await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    await takeShot("export-remaining-rows.png");
  });

  // 9열 시트는 창이 좁으면 칸이 차례대로 줄고(합 1,114px까지, 사용자 결정 2026-12-30), 그래도 모자랄 때만 가로로 굴린다 - 상자를 끌어 옮기고, 그 자리는 다시 열어도 남고, 폭에 맞추기는 창 폭에 담는다(사용자 요청 2026-12-12 H1)
  await runStep("export: the wide sheet pans by dragging and Fit to width squeezes it", {}, async ({ page }) => {
    await page.goto(`${BASE}/bundles/${enBundleId}/export`);
    await wait(page, "export-restructuring-sheet");
    const frame = page.locator('[data-testid="export-restructuring-sheet"]');
    const readSizes = () => frame.evaluate((el) => ({ frame: el.clientWidth, table: Math.round(el.querySelector("table").getBoundingClientRect().width), left: el.scrollLeft }));
    for (const width of [1440, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const sizes = await readSizes();
      check(`all nine columns fit a ${width}px window`, sizes.table <= sizes.frame + 1, JSON.stringify(sizes));
    }
    await page.setViewportSize({ width: 1100, height: 800 });
    const before = await readSizes();
    check("on a narrower window the table keeps its narrowest columns and is wider than the frame", before.table >= 1114 && before.table > before.frame, JSON.stringify(before));
    const box = await frame.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 120, box.y + 60, { steps: 6 });
    await page.mouse.up();
    const dragged = await readSizes();
    check("dragging the table moves it sideways", dragged.left >= 60, JSON.stringify(dragged));
    check("dragging does not select text", (await page.evaluate(() => String(getSelection()))) === "");
    await page.reload();
    await wait(page, "export-restructuring-sheet");
    const reloaded = await readSizes();
    check("the sideways place is kept after reopening", Math.abs(reloaded.left - dragged.left) <= 2, JSON.stringify({ dragged: dragged.left, reloaded: reloaded.left }));
    await page.locator('[data-testid="export-fit"]').click();
    const fitted = await readSizes();
    check("Fit to width squeezes the columns", (await page.locator('[data-testid="export-fit"]').getAttribute("aria-pressed")) === "true" && fitted.table < before.table, JSON.stringify(fitted));
    // 다음 단계 · 다음 실행을 위해 처음 모양으로
    await page.locator('[data-testid="export-fit"]').click();
    await frame.evaluate((el) => { el.scrollLeft = 0; el.dispatchEvent(new Event("scroll")); });
  });

  await runStep("export: preview tabs", {}, async ({ page, takeShot }) => {
    // Excel에는 사람이 넣은 글만 나간다(사용자 결정 2026-12-11) - 바뀐 행 하나에 비교 글을 넣고 본다
    const mappings = await json(await callApi(page, "GET", `/bundles/${enBundleId}/mappings`));
    const changed = mappings.paragraphs.flatMap((state) => state.cards).find((card) => card.state === "changed" && card.editable);
    const entered = await callApi(page, "POST", `/bundles/${enBundleId}/mappings/save`, {
      data: { revision: mappings.revision, ops: [{ op: "edit_row", mapping_id: changed?.id ?? 0, change_summary: { source: "compare" } }] },
    });
    check("a comparison is entered on a changed row", entered.status() === 200, String(entered.status()));
    await openExport(page);
    check("Restructuring is the first tab", (await page.locator('[data-testid="export-tab-restructuring"]').getAttribute("aria-selected")) === "true");
    check("the nine headers of the first sheet", JSON.stringify(await readHeaders(page, "restructuring")) === JSON.stringify(R_HEADERS), JSON.stringify(await readHeaders(page, "restructuring")));
    const body = await page.locator('[data-testid="export-restructuring-sheet"] tbody').innerText();
    check("a deleted group reads Deleted", body.includes("Deleted"));
    check("cells shared with the row above are faint in the preview", (await page.locator('[data-testid="export-restructuring-sheet"] td[data-shared]').count()) > 0);
    // 붙는 앞 세 칸 위에서 As-is 띠가 라벨 몫 · 같은 색 빈 몫으로 갈린다(H1) - 라벨 둘과 아홉 칸을 다 덮는지 본다
    const bands = await page.locator('[data-testid="export-restructuring-sheet"] .sv-band').evaluateAll((cells) => cells.map((cell) => ({ label: (cell.querySelector(".sv-band-label")?.textContent ?? "").trim(), span: cell.colSpan, tone: cell.dataset.tone })));
    const labelled = bands.filter((band) => band.label !== "").map((band) => band.label);
    check("the As-is · To-be bands are drawn", JSON.stringify(labelled) === JSON.stringify(["As-is", "To-be"]) && bands.reduce((sum, band) => sum + band.span, 0) === 9 && bands.filter((band) => band.tone === "asis").reduce((sum, band) => sum + band.span, 0) === 4, JSON.stringify(bands));
    // Change summary는 서버가 계산한 조각(segments)을 파일과 같은 색으로 그린다 - 빠진 글 빨강 취소선 · 더한 글 초록(화면은 계산하지 않는다)
    const preview = await json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`));
    const pieces = preview.sheets[0].rows.flatMap((row) => Object.values(row.segments ?? {}).flat());
    const shownPieces = page.locator('[data-testid="export-restructuring-sheet"] td[data-rich] .sv-seg');
    check("the Change summary cells draw every piece the server sent", pieces.length > 0 && (await shownPieces.count()) === pieces.length, `${pieces.length} pieces, ${await shownPieces.count()} drawn`);
    const look = await page.evaluate(() => {
      const read = (kind) => {
        const piece = document.querySelector(`[data-testid="export-restructuring-sheet"] .sv-seg[data-kind="${kind}"]`);
        return piece === null ? null : { color: getComputedStyle(piece).color, line: getComputedStyle(piece).textDecorationLine };
      };
      return { del: read("del"), add: read("add"), same: read("same") };
    });
    check(
      "deleted words are red and struck through, added words green, kept words plain",
      (look.del === null || (look.del.line.includes("line-through") && look.del.color !== look.same?.color)) && (look.add === null || (!look.add.line.includes("line-through") && look.add.color !== look.same?.color)) && (look.del !== null || look.add !== null),
      JSON.stringify(look),
    );
    await takeShot("export-restructuring.png");

    await page.locator('[data-testid="export-tab-documents"]').click();
    await wait(page, "export-documents-sheet");
    check("the Documents tab lists the documents", (await readHeaders(page, "documents"))[0] === "Side" && (await page.locator('[data-testid^="export-documents-row-"]').count()) > 0);
    await page.locator('[data-testid="export-tab-info"]').click();
    await wait(page, "export-info-sheet");
    check("the Info tab has two columns", JSON.stringify(await readHeaders(page, "info")) === JSON.stringify(["Item", "Value"]));
    check("Info names the bundle", (await page.locator('[data-testid="export-info-sheet"] tbody').innerText()).includes("BND-"));
  });

  // 여러 To-be를 한 행으로(사용자 결정 2026-12-30) - 묶음의 값이라 끝에 처음 값으로 되돌리고, 보낸 것도 되돌린다
  await runStep("export: one As-is sent to two places is one row, or a row each", {}, async ({ page, takeShot }) => {
    const readPreview = async () => json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`));
    const before = await readPreview();
    const sent = before.sheets[0].rows.filter((row) => row.meta?.paragraph_id != null && (row.meta.groups?.length ?? 0) > 0);
    const places = [...new Set(sent.flatMap((row) => row.meta.groups.flatMap((group) => group.steps.flatMap((step) => step.paragraph_ids))))].slice(0, 2);
    const paragraph = sent[0]?.meta.paragraph_id ?? 0;
    const save = await callApi(page, "POST", `/bundles/${enBundleId}/mappings/save`, {
      data: { revision: before.revision, ops: [{ op: "set", sources: [{ kind: "paragraph", id: paragraph }], targets: places.map((id) => ({ kind: "paragraph", id })) }] },
    });
    check("one As-is goes to two places", places.length === 2 && save.status() === 200, String(save.status()));
    const readRows = async () => (await readPreview()).sheets[0].rows.filter((row) => row.meta?.paragraph_id === paragraph);
    const together = await readRows();
    await openExport(page);
    const rows = page.locator('[data-testid^="export-restructuring-row-"]:is(tr)');
    const drawn = await rows.count();
    check("both places stand in one row", together.some((row) => row.meta.card_ids.length === 2) && (await page.locator('[data-testid="export-layout-one"]').getAttribute("aria-pressed")) === "true");
    const lines = together.flatMap((row) => row.meta.groups ?? []).length;
    check("the screen draws no number marks", lines > 0 && !/[①②]/.test(await page.locator('[data-testid="export-restructuring-sheet"] tbody').innerText()));
    await takeShot("export-one-row.png");
    await Promise.all([page.waitForResponse((response) => response.url().includes("/export/layout") && response.status() === 200, { timeout: T }), page.locator('[data-testid="export-layout-each"]').click()]);
    await page.waitForFunction((n) => document.querySelectorAll('tr[data-testid^="export-restructuring-row-"]').length > n, drawn, { timeout: T });
    check("Row each gives every place its own row", (await readRows()).every((row) => row.meta.card_ids.length <= 1));
    await Promise.all([page.waitForResponse((response) => response.url().includes("/export/layout") && response.status() === 200, { timeout: T }), page.locator('[data-testid="export-layout-one"]').click()]);
    await page.waitForFunction((n) => document.querySelectorAll('tr[data-testid^="export-restructuring-row-"]').length === n, drawn, { timeout: T });
    const headers = await readHeaders(page, "restructuring");
    await page.locator('[data-testid="export-title"]').click();
    check("Title takes its column off the screen", (await readHeaders(page, "restructuring")).length === headers.length - 1);
    await page.locator('[data-testid="export-title"]').click();
    const undo = await callApi(page, "POST", `/bundles/${enBundleId}/mappings/undo`, { data: { revision: (await readPreview()).revision } });
    check("the send is taken back", undo.status() === 200, String(undo.status()));
  });

  // Step No. 줄여 쓰기(사용자 결정 2026-12-30) - 하나 · Shift 끌기로 바꾼 것은 Undo로, 보낸 것은 끝에 되돌려 시드의 매핑을 그대로 둔다
  await runStep("export: the table marks the row, the column and the same document under the pointer, right-click goes places, double-click writes", {}, async ({ page, takeShot }) => {
    await openExport(page);
    const sheet = page.locator('[data-testid="export-restructuring-sheet"]');
    const rows = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`))).sheets[0].rows;
    const docsOf = (row) => (row.meta?.groups ?? []).flatMap((group) => group.docs);
    const at = rows.findIndex((row) => row.meta?.paragraph_id != null && docsOf(row).some((doc) => rows.filter((other) => docsOf(other).some((one) => one.document_id === doc.document_id)).length > 1));
    const doc = docsOf(rows[at]).find((item) => rows.filter((other) => docsOf(other).some((one) => one.document_id === item.document_id)).length > 1);
    const sameRows = rows.flatMap((row, index) => (docsOf(row).some((one) => one.document_id === doc.document_id) ? [index] : []));
    const cell = sheet.locator(`tr[data-r="${at}"] td[data-id][data-doc="${doc.document_id}"]`).first();
    await cell.scrollIntoViewIfNeeded();
    await cell.hover();
    const marks = await page.evaluate(() => {
      const frame = document.querySelector('[data-testid="export-restructuring-sheet"]');
      const tone = (selector) => getComputedStyle(frame.querySelector(selector));
      return { rows: [...new Set([...frame.querySelectorAll("tr[data-over]")].map((row) => row.dataset.r))], columns: [...new Set([...frame.querySelectorAll("[data-over-col]")].map((item) => item.dataset.c))].length, here: tone('td[data-id][data-same="here"]').backgroundImage, other: tone('td[data-id][data-same="other"]').backgroundImage, weights: [Number(tone('td[data-id][data-same="here"]').fontWeight), Number(tone('td[data-id][data-same="other"]').fontWeight)] };
    });
    check("one row and one column are marked, and the same document elsewhere is marked more lightly", marks.rows.join() === String(at) && marks.columns === 1 && marks.here !== marks.other && marks.other !== "none" && marks.weights[0] > marks.weights[1], JSON.stringify(marks));
    check("the document number shows a pointer", (await cell.evaluate((element) => getComputedStyle(element).cursor)) === "pointer");
    await takeShot("export-pointer.png");

    await cell.click({ button: "right" });
    await wait(page, "export-restructuring-menu");
    check("the list of rows stays folded until its document is pointed at", (await page.locator('[data-testid^="export-restructuring-menu-row-"]').count()) === 0);
    await page.locator(`[data-testid="export-restructuring-menu-doc-${doc.document_id}"]`).hover();
    await wait(page, `export-restructuring-menu-doc-${doc.document_id}-list`);
    const listed = await page.locator('[data-testid^="export-restructuring-menu-row-"]').evaluateAll((items) => items.map((item) => Number(item.dataset.testid.split("-").pop())));
    check("the menu lists every row sent to that document", JSON.stringify(listed) === JSON.stringify(sameRows), `${listed} / ${sameRows}`);
    await takeShot("export-menu.png");
    const other = sameRows.find((index) => index !== at);
    await page.locator(`[data-testid="export-restructuring-menu-row-${other}"]`).click();
    check("picking a row closes the menu and shows that row", (await page.locator('[data-testid="export-restructuring-menu"]').count()) === 0 && (await sheet.locator(`tr[data-r="${other}"]`).first().isVisible()));
    const unsentAt = rows.findIndex((row) => row.meta?.paragraph_id != null && docsOf(row).length === 0);
    await sheet.locator(`tr[data-r="${unsentAt}"] td[data-c="0"]`).click({ button: "right" });
    check("a row not sent keeps the same menu, its To-be and its list turned off", (await page.locator('[data-testid="export-restructuring-menu-tobe-none"]').isDisabled()) && (await page.locator('[data-testid="export-restructuring-menu-doc-none"]').isDisabled()));
    await takeShot("export-menu-unsent.png");
    await page.keyboard.press("Escape");

    const editAt = rows.findIndex((row) => (row.meta?.edit_cols?.length ?? 0) > 0 && row.segments === undefined && row.meta.mixed_cols === undefined);
    const text = page.locator(`[data-testid="export-restructuring-row-${editAt}-cell-${rows[editAt].meta.edit_cols[0]}"]`);
    await text.scrollIntoViewIfNeeded();
    const box = await text.boundingBox();
    await page.mouse.click(box.x + 14, box.y + box.height - 3);
    check("one press of a text cell opens nothing", (await sheet.locator("textarea").count()) === 0);
    await page.mouse.dblclick(box.x + 14, box.y + box.height - 3);
    check("a double-click opens the cell to write", (await text.locator("textarea").count()) === 1);
    await page.keyboard.press("Escape");

    await sheet.locator(`tr[data-r="${at}"] td[data-c="0"]`).click({ button: "right" });
    await page.locator(`[data-testid="export-restructuring-menu-asis-${rows[at].meta.paragraph_id}"]`).click();
    await wait(page, "assign-board");
    check("the menu opens the As-is in Assign", new URL(page.url()).searchParams.get("paragraph") === String(rows[at].meta.paragraph_id), page.url());
  });

  // 글 칸 나누기(사용자 결정 2026-12-31) - 보낸 것과 쓴 글은 끝에 되돌린다
  await runStep("export: a text that differs by To-be splits its cell, a split line is written in place for that To-be, and Excel says a shared line once", {}, async ({ page, takeShot }) => {
    const readPreview = async () => json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`));
    const post = async (path, data) => (await callApi(page, "POST", `/bundles/${enBundleId}/mappings/${path}`, { data: { revision: (await readPreview()).revision, ...data } })).status();
    const before = await readPreview();
    const [sheet] = before.sheets;
    const [summary, justification] = ["change", "justification"].map((key) => sheet.column_keys.indexOf(key));
    const sent = sheet.rows.filter((row) => row.meta?.paragraph_id != null && (row.meta.groups?.length ?? 0) > 0);
    const places = [...new Set(sent.flatMap((row) => row.meta.groups.flatMap((group) => group.steps.flatMap((step) => step.paragraph_ids))))].slice(0, 2);
    const paragraph = sent[0]?.meta.paragraph_id ?? 0;
    const readRow = (preview) => preview.sheets[0].rows.map((row, index) => ({ row, index })).find(({ row }) => row.meta?.paragraph_id === paragraph);
    const statuses = [await post("save", { ops: [{ op: "set", sources: [{ kind: "paragraph", id: paragraph }], targets: places.map((id) => ({ kind: "paragraph", id })) }] })];
    const ids = readRow(await readPreview()).row.meta.card_ids;
    statuses.push(await post("save", { ops: ids.map((id, at) => ({ op: "edit_row", mapping_id: id, change_summary: { source: "manual", text: "Same smoke text." }, justification_extra: `Smoke ${at + 1}.` })) }));
    const { row, index } = readRow(await readPreview());
    check("two places get one summary and two justifications", ids.length === 2 && statuses.every((status) => status === 200), JSON.stringify(statuses));
    check("the server splits only the text that differs, place by place", JSON.stringify(row.meta.mixed_cols) === JSON.stringify([justification]) && row.meta.places.length === 2 && row.meta.groups.length === 2, JSON.stringify(row.meta.places));

    await openExport(page);
    const line = (at, column) => page.locator(`[data-testid="export-restructuring-row-${index}${at === 0 ? "" : `-line-${at}`}-cell-${column}"]`);
    const shown = [await line(0, justification).innerText(), await line(1, justification).innerText()].map((text) => text.trim());
    check("each line shows the text of its own To-be, without the names Excel adds", JSON.stringify(shown) === JSON.stringify(row.meta.places.map((place) => place.texts[justification])), JSON.stringify(shown));
    check("the same text stays one cell over both lines", (await line(0, summary).getAttribute("rowspan")) === "2" && (await line(1, summary).count()) === 0);
    check("the split is a dashed line", (await line(1, justification).evaluate((cell) => getComputedStyle(cell).borderTopStyle)) === "dashed" || (await line(1, justification).evaluate((cell) => getComputedStyle(cell).backgroundImage)) !== "none");
    await takeShot("export-split.png");

    // Excel look - 보이는 행만, 받은 파일의 글 그대로
    const look = page.locator('[data-testid="export-restructuring-look"]');
    const lookWindow = page.locator('[data-testid="export-restructuring-look-window"]');
    const lookBox = await look.boundingBox();
    await page.mouse.move(lookBox.x + lookBox.width / 2, lookBox.y + lookBox.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await lookWindow.waitFor({ timeout: T });
    const looked = await lookWindow.locator("tbody tr").evaluateAll((rows) => rows.map((element) => ({ index: Number(element.dataset.testid.split("-").pop()), cells: [...element.cells].map((cell) => cell.textContent) })));
    const dir = mkdtempSync(join(tmpdir(), "smoke-look-"));
    try {
      const path = join(dir, "look.xlsx");
      writeFileSync(path, await (await callApi(page, "GET", `/bundles/${enBundleId}/export.xlsx`)).body());
      const written = JSON.parse(String(execFileSync(findBackendPython(), ["-I", "-c", READ_XLSX, path]))).Restructuring;
      const first = written.findIndex((cells) => JSON.stringify(cells) === JSON.stringify(R_HEADERS)) + 1;
      const differ = looked.filter(({ index: at, cells }) => first + at < written.length && JSON.stringify(cells) !== JSON.stringify(written[first + at].map((value) => (value === null ? "" : String(value)))));
      check("Excel look shows the rows in view with the texts of the file", first > 0 && looked.length > 0 && looked.some(({ index: at }) => at === index) && differ.length === 0, JSON.stringify(differ.slice(0, 2)));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    const ratio = await lookWindow.locator(".xl-letters th").evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().width));
    check("and the column widths keep the ratio of the file", ratio.every((width, at) => Math.abs(width / ratio[0] - sheet.file_widths[at] / sheet.file_widths[0]) < 0.02), JSON.stringify(ratio));
    await takeShot("export-excel-look.png");
    await page.keyboard.press("Escape");
    check("Esc closes it", (await lookWindow.count()) === 0);
    await page.mouse.down();
    await page.waitForTimeout(400);
    const isHeldOpen = await lookWindow.isVisible();
    await page.mouse.up();
    await lookWindow.waitFor({ state: "detached", timeout: T });
    check("a long press shows it only while held", isHeldOpen);

    // 나뉜 줄은 그 자리에서 쓰고 그 To-be의 글만 바뀐다(사용자 결정 2026-12-31) - Enter는 같은 행의 다음 줄로
    const input = page.locator('[data-testid="sheet-cell-input"]');
    const isAt = async (at) => (await line(at, justification).locator('[data-testid="sheet-cell-input"]').count()) === 1;
    await line(0, justification).dblclick();
    await input.waitFor({ timeout: T });
    check("a double-click writes in that line, without the window", (await isAt(0)) && (await input.inputValue()) === shown[0] && (await page.locator('[data-testid="assign-edit-save"]').count()) === 0);
    await input.fill(`${shown[1]}\nOnly here.`);
    const isSaved = page.waitForResponse((response) => response.url().endsWith(`/bundles/${enBundleId}/mappings/save`) && response.request().method() === "POST", { timeout: T });
    await input.press("Enter");
    check("Enter goes to the next line of the same row", (await isAt(1)) && (await input.inputValue()) === shown[1]);
    check("the line is saved", (await isSaved).status() === 200);
    await takeShot("export-split-write.png");
    await input.press("Escape");
    const after = readRow(await readPreview()).row;
    check("only that To-be changed", JSON.stringify(after.meta.places.map((place) => place.texts[justification])) === JSON.stringify([`${shown[1]}\nOnly here.`, shown[1]]), JSON.stringify(after.meta.places));
    check("Excel says the shared line once without a name, and names the To-be of the other", after.cells[justification].startsWith(`${shown[1]}\nOnly here. (`) && after.cells[justification].split(shown[1]).length === 2, after.cells[justification]);

    await line(1, justification).hover();
    await page.locator(`[data-testid="export-restructuring-row-${index}-line-1-window-${justification}"]`).click();
    await wait(page, "assign-edit-save");
    const focused = await page.evaluate(() => document.activeElement?.dataset.testid);
    check("the window starts at the To-be of that line", focused === `assign-edit-justification-${row.meta.places[1].card_id}`, String(focused));
    await takeShot("export-split-window.png");
    await page.locator('[data-testid="assign-edit-cancel"]').click();
    check("the texts and the sending are taken back", (await post("undo", {})) === 200 && (await post("undo", {})) === 200 && (await post("undo", {})) === 200 && readRow(await readPreview()).row.meta.mixed_cols === undefined);
  });

  await runStep("export: a Step No. is written shorter - one by its window, several by Shift + drag, all by the header, and Undo takes each back", {}, async ({ page, takeShot }) => {
    const readPreview = async () => json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`));
    const listPlaces = (preview) => preview.sheets[0].rows.flatMap((row) => (row.meta?.groups ?? []).flatMap((group) => group.steps.flatMap((step) => step.places)));
    const before = await readPreview();
    const target = listPlaces(before).find((place) => place.card_id !== null && place.rules[1] > 0);
    check("the seed has a Step No. with higher levels, all in full", target !== undefined && listPlaces(before).every((place) => place.level === 0) && before.steps.changes[0] === 0, JSON.stringify(before.steps));
    const full = target.levels[0];
    const number = target.levels[target.rules[1]];
    await openExport(page);
    const pills = page.locator('[data-testid="export-restructuring-sheet"] [data-pill]:not([data-fixed])');
    const texts = async () => pills.locator("span").allInnerTexts();
    const start = await texts();
    const at = start.indexOf(full);
    const window_ = page.locator('[data-testid="step-window"]');
    const save = (action) => Promise.all([page.waitForResponse((response) => /\/mappings\/(save|step-levels|undo)/.test(response.url()), { timeout: T }), action()]).then(([response]) => response.status());
    const isBack = () => page.waitForFunction((wanted) => JSON.stringify([...document.querySelectorAll('[data-testid="export-restructuring-sheet"] [data-pill]:not([data-fixed]) > span')].map((el) => el.textContent)) === wanted, JSON.stringify(start), { timeout: T });

    await pills.nth(at).click();
    await wait(page, "step-window");
    await page.locator(`[data-testid="step-window-level-${target.rules[1]}"]`).hover();
    check("pointing at a choice shows it in the table without saving", (await pills.nth(at).innerText()).trim() === number && (await readPreview()).revision === before.revision);
    await takeShot("export-step-window.png");
    check("the choice is saved", (await save(() => page.locator(`[data-testid="step-window-level-${target.rules[1]}"]`).click())) === 200 && (await window_.count()) === 0);
    const one = await readPreview();
    const column = one.sheets[0].column_keys.indexOf("to_step_no");
    check("the server writes the shorter Step No. in that row only", listPlaces(one).filter((place) => place.level > 0).length >= 1 && one.sheets[0].rows.some((row) => row.meta?.card_ids?.includes(target.card_id) && String(row.cells[column]).includes(number) && !String(row.cells[column]).includes(full)));
    check("Ctrl+Z takes it back", (await save(() => page.keyboard.press("Control+z"))) === 200);
    await isBack();

    await pills.last().evaluate((element) => element.scrollIntoView({ block: "center" })); // 마지막 필이 창 맨 아래에 걸리면 끌기가 닿지 않는다
    const [from, to] = [await pills.first().boundingBox(), await pills.last().boundingBox()];
    await page.keyboard.down("Shift");
    await page.mouse.move(from.x + 4, from.y + 4);
    await page.mouse.down();
    await page.mouse.move(to.x + 4, to.y + 4, { steps: 6 });
    const area = await page.locator('[data-testid="export-restructuring-area"]').boundingBox();
    check("the dragged area is drawn from the start to the pointer", area !== null && Math.abs(area.y - (from.y + 4)) <= 2 && Math.abs(area.height - (to.y - from.y)) <= 3, JSON.stringify(area));
    await page.mouse.up();
    check("and goes when the drag ends", await page.locator('[data-testid="export-restructuring-area"]').isHidden());
    await page.keyboard.up("Shift");
    await wait(page, "step-window");
    check("Shift + drag picks every Step in between and no text", (await page.locator("[data-pill][data-picked]").count()) >= start.length && (await page.evaluate(() => String(getSelection()))) === "");
    await page.keyboard.press("Escape");
    // 필이 없는 행 · 표 머리에서 시작해도 된다(사용자 요청 2026-12-30) - 영역이 닿은 행의 필이 골라진다. 필이 하나도 닿지 않으면 창이 뜨지 않는다
    const sheetFrame = page.locator('[data-testid="export-restructuring-sheet"]');
    const dragFrom = async (start, end) => {
      await page.keyboard.down("Shift");
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 6 });
      const isDrawn = await page.locator('[data-testid="export-restructuring-area"]').isVisible();
      const picked = await page.locator("[data-pill][data-picked]").count();
      await page.mouse.up();
      await page.keyboard.up("Shift");
      return { isDrawn, picked };
    };
    await sheetFrame.evaluate((element) => { element.scrollTop = 0; });
    const lastPill = await pills.first().boundingBox();
    const blank = await sheetFrame.locator("tbody tr:not(:has([data-pill])) td").first().boundingBox();
    const nothing = await dragFrom({ x: blank.x + 6, y: blank.y + 4 }, { x: blank.x + 40, y: blank.y + 10 });
    check("a drag over a row without a Step draws the area and opens nothing", nothing.isDrawn && nothing.picked === 0 && (await window_.count()) === 0, JSON.stringify(nothing));
    for (const [name, start] of [["a row without a Step", { x: blank.x + 6, y: blank.y + 4 }], ["the table head", { x: blank.x + 6, y: (await sheetFrame.boundingBox()).y + 8 }]]) {
      const drawn = await dragFrom(start, { x: lastPill.x + 4, y: lastPill.y + 4 });
      await wait(page, "step-window");
      check(`Shift + drag starts from ${name}`, drawn.isDrawn && drawn.picked >= 1 && (await pills.first().getAttribute("data-picked")) === "", JSON.stringify(drawn));
      await page.keyboard.press("Escape");
    }
    await dragFrom({ x: blank.x + 6, y: blank.y + 4 }, { x: lastPill.x + 4, y: lastPill.y + 4 });
    await page.locator('[data-testid="step-window-rule-number"]').hover();
    await takeShot("export-step-rules.png");
    check("Full is off while every Step is in full", await page.locator('[data-testid="step-window-rule-full"]').isDisabled());
    await page.keyboard.press("Escape");
    check("Esc closes the window and the preview goes", (await window_.count()) === 0 && JSON.stringify(await texts()) === JSON.stringify(start));

    await page.locator('[data-testid="export-restructuring-step-head"]').click();
    check("the header changes every Step No.", (await save(() => page.locator('[data-testid="step-window-rule-top"]').click())) === 200);
    const all = await readPreview();
    check("every Step No. is at its top level", listPlaces(all).every((place) => place.card_id === null || place.level === place.rules[3]) && all.steps.changes[3] === 0, JSON.stringify(all.steps));
    check("one Undo takes them all back", (await save(() => page.locator('[data-testid="export-undo"]').click())) === 200 && listPlaces(await readPreview()).every((place) => place.level === 0));
    await isBack();
  });

  // 결과 표의 칸에서 바로 쓰기(사용자 결정 2026-12-29) - 쓴 글은 알림의 Undo로 되돌려 시드의 매핑을 그대로 둔다
  await runStep("export: the two text cells are written in the table - Enter goes to the next empty cell, Empty only, Fill shows what goes in", {}, async ({ page, takeShot }) => {
    const readPreview = async () => json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`));
    const before = await readPreview();
    const [sheet] = before.sheets;
    const column = sheet.column_keys.indexOf("change");
    const empties = sheet.rows.filter((row) => row.meta?.missing_cols.includes(column));
    check("the seed has changed rows without a Change summary", empties.length > 0 && before.missing.change_summary >= empties.length, JSON.stringify(before.missing));
    await openExport(page);
    await page.locator('[data-testid="export-remaining-kind-changedNoSummary"]').click();
    const input = page.locator('[data-testid="sheet-cell-input"]');
    await input.waitFor({ timeout: T });
    check("the card opens the first empty cell here, with Empty only on", new URL(page.url()).pathname.endsWith("/export") && (await page.locator('[data-testid="export-missing-only"]').getAttribute("aria-pressed")) === "true");
    const target = sheet.rows.filter((row) => (row.meta?.missing_cols.length ?? 0) > 0).length;
    const left = await page.locator('[data-testid="export-restructuring-sheet"] tbody tr:not([data-more])').count();
    check("only the rows with an empty cell are left", left === target, `${left} of ${target}`);
    await takeShot("export-write-cell.png");
    await page.keyboard.type("Smoke text.");
    const [saved] = await Promise.all([page.waitForResponse((response) => response.url().includes("/mappings/save"), { timeout: T }), page.keyboard.press("Enter")]);
    check("Enter saves the cell", saved.status() === 200, String(saved.status()));
    const after = await readPreview();
    check("one cell fewer is left", after.missing.change_summary === before.missing.change_summary - 1, JSON.stringify(after.missing));
    const hasNext = before.missing.change_summary + before.missing.justification > 1;
    check("Enter opens the next empty cell, empty", !hasNext || (await input.inputValue()) === "");
    if (hasNext) {
      // 넘어간 빈 칸에서 바로 누른 Ctrl+Z도 방금 저장한 칸을 되돌린다(2026-12-29)
      const [undone] = await Promise.all([page.waitForResponse((response) => response.url().includes("/mappings/undo"), { timeout: T }), page.keyboard.press("Control+z")]);
      check("Ctrl+Z in the next, still empty cell takes the last text back and leaves the cell open", undone.status() === 200 && (await readPreview()).missing.change_summary === before.missing.change_summary && (await input.count()) === 1);
      await page.keyboard.press("Escape");
      await page.locator('td[data-edit]:has(.sv-todo) [data-testid*="-edit-"]').first().click();
      await page.keyboard.type("Smoke text.");
      await Promise.all([page.waitForResponse((response) => response.url().includes("/mappings/save"), { timeout: T }), page.keyboard.press("Enter")]);
      await page.keyboard.press("Escape");
    }
    check("Esc closes the cell and the row stays marked", (await input.count()) === 0 && (await page.locator("tr[data-here]").count()) === 1);
    await page.locator(".toast-action").last().click();
    await page.waitForFunction((n) => document.querySelector('[data-testid="export-remaining-kind-changedNoSummary"]')?.getAttribute("data-count") === String(n), before.unresolved.find((item) => item.key === "changedNoSummary").count, { timeout: T });
    check("Undo takes the text back", (await readPreview()).missing.change_summary === before.missing.change_summary);
    if (before.fillable.rows > 0) {
      await page.locator('[data-testid="export-fill"]').click();
      await wait(page, "export-fill-bar");
      const cells = await page.locator("td[data-fill]").allInnerTexts();
      check("Fill shows the text in every cell it goes to, before saving", cells.length > 0 && cells.every((text) => text.trim() === "N/A"), JSON.stringify(cells));
      await takeShot("export-fill.png");
      await page.keyboard.press("Escape");
      check("Esc closes Fill", (await page.locator('[data-testid="export-fill-bar"]').count()) === 0);
      // 채운 것은 알림이 사라진 뒤에도 표 위의 Undo · Ctrl+Z로 되돌린다(사용자 요청 2026-12-29)
      const undo = page.locator('[data-testid="export-undo"]');
      check("Undo is off while nothing was saved here", await undo.isDisabled());
      await page.locator('[data-testid="export-fill"]').click();
      await Promise.all([page.waitForResponse((response) => response.url().includes("/fill-unchanged"), { timeout: T }), page.locator('[data-testid="export-fill-save"]').click()]);
      await page.locator('[data-testid="export-undo"]:enabled').waitFor({ timeout: T });
      check("the fill is saved", (await readPreview()).fillable.rows === 0);
      await Promise.all([page.waitForResponse((response) => response.url().includes("/mappings/undo"), { timeout: T }), page.keyboard.press("Control+z")]);
      check("Ctrl+Z empties every filled cell again", (await readPreview()).fillable.rows === before.fillable.rows);
      await page.locator('[data-testid="export-undo"]:disabled').waitFor({ timeout: T });
    }
  });

  // 빈 칸만을 켜지 않은 Enter와 칸이 미끄러지는 움직임(사용자 결정 2026-12-30) - 고치지 않고 지나가 시드를 바꾸지 않는다
  await runStep("export: Enter goes down one cell at a time, the box slides there, and an empty cell opens after its dot", {}, async ({ page, takeShot }) => {
    const { sheets } = await json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`));
    const [sheet] = sheets;
    const column = sheet.column_keys.indexOf("change");
    const rows = sheet.rows.map((row, index) => ({ row, index })).filter(({ row }) => row.meta?.edit_cols?.includes(column) && row.segments?.[column] === undefined && !row.over_limit?.includes(column) && !row.meta.mixed_cols?.includes(column))
      .filter(({ row }, at, all) => at === 0 || row.meta.card_id !== all[at - 1].row.meta.card_id); // 한 카드가 갈린 두 행은 글이 하나라 지나간다
    await openExport(page);
    const cellAt = (index) => page.locator(`[data-testid="export-restructuring-row-${index}-cell-${column}"]`);
    await cellAt(rows[0].index).dblclick();
    await wait(page, "sheet-cell-input");
    const readPlace = () =>
      page.locator('[data-testid="sheet-cell-editor"]').evaluate((editor) => {
        const box = editor.querySelector(".sv-ed-box").getBoundingClientRect();
        const cell = editor.closest("td").getBoundingClientRect();
        return { row: Number(editor.closest("tr").dataset.r), off: Math.round(Math.abs(box.top - cell.top) + Math.abs(box.right - cell.right)), isGliding: editor.dataset.gliding !== undefined };
      });
    const isStill = () => page.waitForFunction(() => document.querySelector('[data-testid="sheet-cell-editor"]')?.dataset.gliding === undefined, null, { timeout: T });
    const visited = [];
    const wrong = [];
    for (const { row, index } of rows.slice(0, 8)) {
      await isStill();
      const place = await readPlace();
      visited.push(place.row);
      const isMissing = row.meta.missing_cols.includes(column);
      if (place.off > 1 || (await page.locator('[data-testid="sheet-cell-todo"]').count()) !== (isMissing ? 1 : 0) || (await page.locator('[data-testid="sheet-cell-input"]').inputValue()) !== row.cells[column]) wrong.push({ index, ...place });
      if (isMissing) await takeShot("export-cell-empty.png");
      if (visited.length < Math.min(rows.length, 8)) await page.keyboard.press("Enter");
    }
    check("Enter visits every cell of the column in order, written or not", JSON.stringify(visited) === JSON.stringify(rows.slice(0, 8).map(({ index }) => index)), JSON.stringify(visited));
    check("the box stands on its cell with its text, and only an empty cell has the dot", wrong.length === 0, JSON.stringify(wrong));
    await page.keyboard.press("Escape");
  });

  // 영문으로 바꾸기(사용자 결정 2026-12-30) - 응답을 늦춰, 기다리지 않고 칸을 떠나도 이어지는지 본다. 사내 모델은 가로채 고정 글로 답한다
  await runStep("export: Turn into English goes on after the cell is left, and goes in only when asked", {}, async ({ page, takeShot }) => {
    const ENGLISH = "Merged into 7.3 due to duplicate content.";
    let asked = null;
    await page.route("**/api/pick-lists/suggest", (route) => route.fulfill({ json: { items: [], can_translate: true } }));
    await page.route("**/pick-lists/translate", async (route) => {
      asked = route.request().postDataJSON();
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.fulfill({ json: { text: ENGLISH, wording: { used: 2, listed: 1, titles: 1 }, failure: null } });
    });
    const waitSave = () => page.waitForResponse((response) => response.url().includes("/mappings/save"), { timeout: T });
    await openExport(page);
    await page.locator('[data-testid="export-remaining-kind-changedNoSummary"]').click();
    const input = page.locator('[data-testid="sheet-cell-input"]');
    await input.waitFor({ timeout: T });
    await page.keyboard.type("중복 내용이라 7.3으로 통합함");
    await page.locator('[data-testid="sheet-cell-suggest-translate"]:not([disabled])').click();
    const [korean] = await Promise.all([waitSave(), page.keyboard.press("Enter")]);
    check("leaving the cell saves the Korean and goes on", korean.status() === 200 && (await page.locator('[data-testid="sheet-cell-mark-wait"]').count()) === 1);
    if ((await input.count()) > 0) await page.keyboard.press("Escape");
    await wait(page, "sheet-cell-mark-card");
    check("the row's cards and the field go with the text", asked.field === "change_summary" && asked.mapping_ids.length > 0, JSON.stringify(asked));
    check("the English is shown under its cell with what it follows, and the cell keeps the Korean", (await getText(page, "sheet-cell-mark-card")).includes(ENGLISH) && (await getText(page, "sheet-cell-mark-card-wording")).includes("2") && (await page.locator("td", { hasText: "중복 내용이라" }).count()) === 1);
    await takeShot("export-english.png");
    // 바깥을 누르면 접히고 표시가 남는다(사용자 결정 2026-12-30)
    await page.locator('[data-testid="export-restructuring-headers"] th').first().click();
    check("a press outside folds the English and leaves its mark", (await page.locator('[data-testid="sheet-cell-mark-card"]').count()) === 0 && (await page.locator('[data-testid="sheet-cell-mark"]').count()) === 1);
    await page.locator('[data-testid="sheet-cell-mark"]').click();
    await wait(page, "sheet-cell-mark-card");
    const [english] = await Promise.all([waitSave(), page.locator('[data-testid="sheet-cell-mark-card-put"]').click()]);
    check("Put in saves the English", english.status() === 200 && english.request().postDataJSON().ops[0].change_summary.text === ENGLISH);
    for (let left = 2; left > 0; left -= 1) {
      const [undone] = await Promise.all([page.waitForResponse((response) => response.url().includes("/mappings/undo"), { timeout: T }), page.keyboard.press("Control+z")]);
      check("Undo takes one save back", undone.status() === 200);
      await page.waitForTimeout(300);
    }
  });

  await runStep("export: download excel", {}, async ({ page }) => {
    const before = await json(await callApi(page, "GET", `/bundles/${enBundleId}`));
    await openExport(page);
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: T }), page.locator('[data-testid="export-download"]').click()]);
    const name = download.suggestedFilename();
    check("the file is named Restructuring · time · bundle title", FILE_NAME.exec(name)?.[1] === before.title, name);
    const dir = mkdtempSync(join(tmpdir(), "sopa-smoke-export-"));
    try {
      const path = join(dir, name);
      await download.saveAs(path);
      const sheets = JSON.parse(String(execFileSync(findBackendPython(), ["-I", "-c", READ_XLSX, path])));
      check("the file has the two sheets", JSON.stringify(Object.keys(sheets)) === JSON.stringify(["Restructuring", "Info"]), JSON.stringify(Object.keys(sheets)));
      const headerAt = sheets.Restructuring.findIndex((row) => JSON.stringify(row) === JSON.stringify(R_HEADERS));
      const documentsAt = sheets.Restructuring.findIndex((row) => row[0] === "Documents");
      check("the documents stand above the nine headers", sheets.Restructuring[0][0] === before.title && documentsAt > 0 && documentsAt < headerAt, `${documentsAt} · ${headerAt}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    const after = await json(await callApi(page, "GET", `/bundles/${enBundleId}`));
    check("downloading leaves the bundle revision as it was", after.revision === before.revision && after.updated_at === before.updated_at, `${before.revision} → ${after.revision}`);
    // 표를 연 사이 행 묶기가 바뀌었다 - 받는 파일은 지금 값이고 표도 그것에 맞춘다(2026-12-30)
    const notice = page.locator('[data-testid="toast-info"]').filter({ hasText: "reloaded to match the Excel" });
    check("a file that matches the table says nothing", (await notice.count()) === 0);
    const setLayout = (layout) => callApi(page, "PUT", `/bundles/${enBundleId}/export/layout`, { data: { row_layout: layout } });
    check("someone else changes the row layout", (await setLayout("each")).status() === 200);
    try {
      await Promise.all([page.waitForEvent("download", { timeout: T }), page.locator('[data-testid="export-download"]').click()]);
      await page.locator('[data-testid="export-layout-each"][aria-pressed="true"]').waitFor({ timeout: T });
      check("the table follows the file, with one notice", (await notice.count()) === 1);
    } finally {
      await setLayout("one");
    }
  });
}
