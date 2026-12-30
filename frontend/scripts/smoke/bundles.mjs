// Smoke steps for the bundle list, the New bundle window and the frame every bundle screen shares (the top bar's bundle place, three-step strip).
// Run through ../pw-smoke-sop.mjs (ONLY="bundles:"). The seeded bundles are read only; what a step creates it deletes again.

import { BASE, SEED_KO_TITLE, T, callApi, check, enBundleId, getText, koBundleId, runStep, wait } from "./common.mjs";

const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const SMOKE_TITLE = "SYNTHETIC smoke bundle";
const SMOKE_JUSTIFICATION = "Synthetic: made by the smoke run.";

const readStages = (page) =>
  page.locator('[data-testid^="stage-nav-"]').evaluateAll((els) => els.map((el) => [el.dataset.stage, el.textContent.replace(/^\d+/, "").trim(), el.getAttribute("aria-current")]));

export async function run() {
  await runStep("bundles: New bundle needs a language, then opens the three steps", {}, async ({ page, takeShot }) => {
    let createdId = null;
    try {
      await page.goto(`${BASE}/`);
      await wait(page, "bundles-new");
      await page.locator('[data-testid="bundles-new"]').click();
      await wait(page, "new-bundle");
      const create = page.locator('[data-testid="new-bundle-create"]');
      check("Create is off in the empty window", await create.isDisabled());
      await page.locator('[data-testid="new-bundle-title"]').fill(SMOKE_TITLE);
      const ko = page.locator('[data-testid="new-bundle-lang-ko"]');
      const en = page.locator('[data-testid="new-bundle-lang-en"]');
      check("no output language is picked by default", !(await ko.isChecked()) && !(await en.isChecked()));
      check("Create stays off until a language is picked", await create.isDisabled());
      const tip = (await page.locator('[data-testid="new-bundle-lang-tip"]').getAttribute("aria-label")) ?? "";
      check("the language tip says it cannot be changed later", tip.includes("cannot be changed"), tip);
      await en.check();
      check("Create turns on once a language is picked", await create.isEnabled());
      await page.locator('[data-testid="new-bundle-justification"]').fill(SMOKE_JUSTIFICATION);
      await takeShot("bundle-new-window.png");
      await create.click();
      await page.waitForURL(/\/bundles\/\d+$/, { timeout: T });
      createdId = Number(new URL(page.url()).pathname.split("/").pop());

      // 묶음 첫 화면 = Documents 단계
      await wait(page, "documents-empty");
      check("the top bar shows the bundle title", (await getText(page, "top-bar-bundle-title")).includes(SMOKE_TITLE), await getText(page, "top-bar-bundle-title"));
      check("the top bar shows the output language", (await getText(page, "top-bar-output-lang")).trim() === "English", await getText(page, "top-bar-output-lang"));
      // 코드 · 역할 · 사유는 제목을 누르면 뜨는 판에 있다(사용자 결정 2026-12-11 Q2 - 옛 머리 줄을 상단 막대로)
      await page.locator('[data-testid="top-bar-bundle-title"]').click();
      await wait(page, "bundle-info");
      check("the bundle details show code, title and language", /^BND-\d{4}$/.test((await getText(page, "bundle-code")).trim()) && (await getText(page, "bundle-title")).includes(SMOKE_TITLE) && (await getText(page, "bundle-output-lang")).trim() === "English");
      check("the creator is the owner", (await getText(page, "bundle-my-role")).trim() === "Owner", await getText(page, "bundle-my-role"));
      check("the bundle justification is shown", (await getText(page, "bundle-justification")).includes(SMOKE_JUSTIFICATION), await getText(page, "bundle-justification"));
      await page.keyboard.press("Escape");
      await page.locator('[data-testid="bundle-info"]').waitFor({ state: "detached", timeout: T });
      const stages = await readStages(page);
      check(
        "the strip is Documents, Assign, Export with Documents current",
        JSON.stringify(stages) === JSON.stringify([["documents", "Documents", "page"], ["assign", "Assign", null], ["export", "Export", null]]),
        JSON.stringify(stages),
      );
      await takeShot("bundle-documents-empty.png");

      await page.locator('[data-testid="stage-nav-assign"]').click();
      await page.waitForURL(/\/bundles\/\d+\/assign$/, { timeout: T });
      await wait(page, "assign-empty");
      check("Assign is the current step on its page", (await page.locator('[data-testid="stage-nav-assign"]').getAttribute("aria-current")) === "page");
      await page.locator('[data-testid="stage-nav-export"]').click();
      await page.waitForURL(/\/bundles\/\d+\/export$/, { timeout: T });
      await wait(page, "export-empty");
      check("Export is the current step on its page", (await page.locator('[data-testid="stage-nav-export"]').getAttribute("aria-current")) === "page");

      // 만든 묶음이 목록에 바로 보인다
      await page.goto(`${BASE}/`);
      await wait(page, `bundles-row-${createdId}`);
      const row = await getText(page, `bundles-row-${createdId}`);
      check("the new bundle is in the list with its language and role", row.includes(SMOKE_TITLE) && row.includes("English") && row.includes("Owner"), row);
      check("the list now has three bundles", (await page.locator('[data-testid^="bundles-row-"]').count()) === 3);
    } finally {
      // 시드 그대로 남긴다 - 다음 실행의 시드 지문이 어긋나지 않게
      if (createdId !== null) {
        const bundle = await (await callApi(page, "GET", `/bundles/${createdId}`)).json();
        const deleted = await callApi(page, "DELETE", `/bundles/${createdId}?revision=${bundle.revision}`);
        check("the smoke bundle is deleted again", deleted.status() === 204, String(deleted.status()));
      }
    }
  });

  // 막대의 Members는 1280부터, 오른쪽 무리 앞(좁은 창은 제목 메뉴에서만 - 아래 "a narrow window" 단계). Edit bundle은 제목 메뉴에만(사용자 결정 2026-12-15). 스모크 기본 폭 1248은 좁은 창이다
  await runStep("bundles: the owner sees Members and Edit bundle", {}, async ({ page, takeShot }) => {
    await page.setViewportSize({ width: 1440, height: 720 });
    await page.goto(`${BASE}/bundles/${koBundleId}`);
    await wait(page, "bundle-members");
    check("the member count is on the button", (await getText(page, "bundle-members")).includes("2"), await getText(page, "bundle-members"));
    const membersX = (await page.locator('[data-testid="bundle-members"]').boundingBox())?.x ?? 0;
    check("Members sits on the right side of the bar", membersX > 720, String(membersX));
    check("no pencil button in the bar", (await page.locator('[data-testid="bundle-edit"]').count()) === 0);
    await page.locator('[data-testid="bundle-members"]').click();
    await wait(page, "members");
    const rows = await page.locator('[data-testid^="members-row-"]').evaluateAll((els) => els.map((el) => el.dataset.testid.replace("members-row-", "")));
    check("owner first, then the editor", JSON.stringify(rows) === JSON.stringify(["qa.member", "qa.lead"]), JSON.stringify(rows));
    check("the owner can add and remove", (await page.locator('[data-testid="members-add"]').count()) === 1 && (await page.locator('[data-testid="members-remove-qa.lead"]').count()) === 1);
    await takeShot("bundle-members.png");
    await page.locator('[data-testid="members-close"]').click();
    await page.locator('[data-testid="members"]').waitFor({ state: "detached", timeout: T });

    await page.locator('[data-testid="top-bar-bundle-title"]').click();
    await wait(page, "bundle-info");
    const items = await page.locator('[data-testid="bundle-info"] [role="menuitem"], [data-testid="bundle-info"] [role="separator"]').evaluateAll((els) => els.map((el) => el.dataset.testid?.replace("bundle-info-", "") ?? "|"));
    check("the owner's title menu is Members, Edit, Reset bundle and Delete, the last two each behind a line", items.join(" ") === "| members edit | reset | delete", items.join(" "));
    await takeShot("bundle-title-menu.png");
    await page.locator('[data-testid="bundle-info-edit"]').click();
    await wait(page, "bundle-edit-window");
    check("the title is ready to edit", (await page.locator('[data-testid="bundle-edit-title"]').inputValue()) === SEED_KO_TITLE);
    const lang = await getText(page, "bundle-edit-lang");
    check("the code and output language are shown as fixed", lang.includes("BND-") && lang.includes("Korean") && lang.includes("fixed at creation"), lang);
    check("the edit window has no delete area", (await page.locator('[data-testid="bundle-delete-zone"]').count()) === 0);
    check("the note shows its length", /^\d+ \/ 2000$/.test((await getText(page, "bundle-edit-justification-count")).trim()), await getText(page, "bundle-edit-justification-count"));
    check("Save is off until something changes", await page.locator('[data-testid="bundle-edit-save"]').isDisabled());
    // 쓰던 글이 있으면 Esc · 바깥 누르기가 먼저 묻는다(사용자 결정 2026-12-23) - 취소하면 글이 그대로고, 고친 것이 없으면 묻지 않고 닫힌다
    const asking = page.locator('[data-testid="discard-text"]');
    const title = page.locator('[data-testid="bundle-edit-title"]');
    await title.fill("SYNTHETIC half written");
    for (const [how, close] of [["Esc", () => page.keyboard.press("Escape")], ["a click outside", () => page.mouse.click(8, 400)]]) {
      await close();
      await wait(page, "discard-text");
      await takeShot("bundle-edit-discard.png");
      check(`the question after ${how} starts on Cancel`, await page.locator('[data-testid="discard-text-cancel"]').evaluate((button) => button === document.activeElement));
      await page.keyboard.press("Escape");
      await asking.waitFor({ state: "detached", timeout: T });
      check(`the text is kept after ${how}`, (await title.inputValue()) === "SYNTHETIC half written");
    }
    await title.fill(SEED_KO_TITLE);
    await page.locator('[data-testid="bundle-edit-cancel"]').click();
    await page.locator('[data-testid="bundle-edit-window"]').waitFor({ state: "detached", timeout: T });
  });

  await runStep("bundles: Delete bundle asks for the title, then returns to the list", {}, async ({ page, takeShot }) => {
    // 새로 만든 묶음만 지운다 - 시드 묶음은 건드리지 않는다
    const title = "SYNTHETIC smoke delete";
    const createdId = (await (await callApi(page, "POST", "/bundles", { data: { title, output_lang: "en" } })).json()).id;
    let deleted = false;
    try {
      await page.setViewportSize({ width: 1440, height: 720 });
      await page.goto(`${BASE}/bundles/${createdId}`);
      await wait(page, "top-bar-bundle-title");
      await page.locator('[data-testid="top-bar-bundle-title"]').click();
      await wait(page, "bundle-info-delete");
      await page.locator('[data-testid="bundle-info-delete"]').click();
      await wait(page, "bundle-delete-window");
      const summary = await getText(page, "bundle-delete-summary");
      check("the window says what goes with the bundle", summary.includes("0 documents") && summary.includes("0 mappings"), summary);
      check("it offers the way to Export first", (await page.locator('[data-testid="bundle-delete-export"]').count()) === 1);
      const confirm = page.locator('[data-testid="bundle-delete-confirm"]');
      check("Delete is off until the title is typed", await confirm.isDisabled());
      await page.locator('[data-testid="bundle-delete-type"]').fill("SYNTHETIC smoke");
      check("a part of the title is not enough", await confirm.isDisabled());
      await page.locator('[data-testid="bundle-delete-type"]').fill(title);
      check("the whole title turns Delete on", await confirm.isEnabled());
      await takeShot("bundle-delete-window.png");
      await confirm.click();
      await page.waitForURL(`${BASE}/`, { timeout: T });
      await wait(page, "bundles-new");
      check("the bundle is gone from the list", (await page.locator(`[data-testid="bundles-row-${createdId}"]`).count()) === 0);
      const gone = await callApi(page, "GET", `/bundles/${createdId}`);
      deleted = gone.status() === 404;
      check("the server no longer has it", deleted, String(gone.status()));
    } finally {
      if (!deleted) {
        const bundle = await (await callApi(page, "GET", `/bundles/${createdId}`)).json();
        await callApi(page, "DELETE", `/bundles/${createdId}?revision=${bundle.revision}`);
      }
    }
  });

  await runStep("bundles: the list opens Edit and Delete from ⋯, in cards and in the table", {}, async ({ page, takeShot }) => {
    const title = "SYNTHETIC smoke list menu";
    const createdId = (await (await callApi(page, "POST", "/bundles", { data: { title, output_lang: "en" } })).json()).id;
    let deleted = false;
    try {
      await page.goto(`${BASE}/`);
      await wait(page, `bundles-menu-${createdId}`);
      await page.locator(`[data-testid="bundles-menu-${createdId}"]`).click();
      await wait(page, `bundles-menu-${createdId}-delete`);
      await takeShot("bundles-list-menu.png");
      await page.locator(`[data-testid="bundles-menu-${createdId}-edit"]`).click();
      await wait(page, "bundle-edit-window");
      check("the card's ⋯ does not open the bundle", new URL(page.url()).pathname === "/", page.url());
      await page.locator('[data-testid="bundle-edit-title"]').fill(`${title} 2`);
      await page.locator('[data-testid="bundle-edit-save"]').click();
      await page.locator(`[data-testid="bundles-link-${createdId}"]`, { hasText: `${title} 2` }).waitFor({ timeout: T });
      await page.locator('[data-testid="bundles-view-table"]').click();
      await page.locator(`[data-testid="bundles-menu-${createdId}"]`).click();
      await wait(page, `bundles-menu-${createdId}-delete`);
      await takeShot("bundles-table-menu.png");
      await page.locator(`[data-testid="bundles-menu-${createdId}-delete"]`).click();
      await wait(page, "bundle-delete-window");
      // 표 칸의 오른쪽 정렬 · 줄바꿈 금지를 물려받으면 글이 한 줄로 이어지고 입력 칸이 창 밖으로 밀린다
      const [panel, input] = await Promise.all(["bundle-delete-window", "bundle-delete-type"].map((testId) => page.locator(`[data-testid="${testId}"]`).boundingBox()));
      check("the title box stays inside the window opened from the table", input.x >= panel.x && input.x + input.width <= panel.x + panel.width, JSON.stringify([panel, input]));
      const summary = await page.locator('[data-testid="bundle-delete-summary"]').evaluate((el) => [getComputedStyle(el).whiteSpace, getComputedStyle(el).textAlign]);
      check("its text wraps and starts on the left", summary[0] === "normal" && summary[1] !== "right", summary.join(" · "));
      await takeShot("bundles-table-delete.png");
      await page.locator('[data-testid="bundle-delete-type"]').fill(`${title} 2`);
      await page.locator('[data-testid="bundle-delete-confirm"]').click();
      await page.locator(`[data-testid="bundles-row-${createdId}"]`).waitFor({ state: "detached", timeout: T });
      deleted = (await callApi(page, "GET", `/bundles/${createdId}`)).status() === 404;
      check("the deleted bundle leaves the table, and the window closes", deleted && (await page.locator('[data-testid="bundle-delete-window"]').count()) === 0);
    } finally {
      if (!deleted) {
        const bundle = await (await callApi(page, "GET", `/bundles/${createdId}`)).json();
        await callApi(page, "DELETE", `/bundles/${createdId}?revision=${bundle.revision}`);
      }
      await page.evaluate(() => localStorage.removeItem("sopa.listView.bundles"));
    }
  });

  await runStep("bundles: Reset bundle empties the open Assign, and one Ctrl+Z brings every mapping back", {}, async ({ page, takeShot }) => {
    // 시드의 영어 묶음(매핑이 있다)에서 하고 되돌려 놓는다
    const path = `/bundles/${enBundleId}/mappings`;
    const read = async () => {
      const { rows, coverage } = await (await callApi(page, "GET", path)).json();
      return JSON.stringify([rows.map(({ id, source_kind, source_id, target_paragraph_id, justification_extra, change_summary }) => [id, source_kind, source_id, target_paragraph_id, justification_extra, change_summary]), coverage.marks]);
    };
    await page.setViewportSize({ width: 1440, height: 720 });
    await page.goto(`${BASE}/bundles/${enBundleId}/assign`);
    await wait(page, "assign-asis-list");
    const before = await read();
    const counts = await (await callApi(page, "GET", `/bundles/${enBundleId}/reset`)).json();
    check("the seeded bundle has something to reset", counts.mappings > 0 && counts.justifications > 0, JSON.stringify(counts));
    const chips = page.locator('[data-testid="assign-asis"] [data-state="assigned"]');
    let isReset = false;
    try {
      await page.locator('[data-testid="top-bar-bundle-title"]').click();
      await wait(page, "bundle-info-reset");
      await page.locator('[data-testid="bundle-info-reset"]').click();
      await wait(page, "bundle-reset-window");
      for (const key of ["mappings", "change_summaries", "justifications", "new_marks", "rechecks"]) {
        const shown = page.locator(`[data-testid="bundle-reset-count-${key}"] dd`);
        await page.waitForFunction(([id, want]) => document.querySelector(`[data-testid="${id}"] dd`)?.textContent === want, [`bundle-reset-count-${key}`, String(counts[key])], { timeout: T }).catch(() => undefined);
        check(`the window counts ${key} as the server does`, (await shown.textContent()) === String(counts[key]), String(await shown.textContent()));
      }
      const confirm = page.locator('[data-testid="bundle-reset-confirm"]');
      check("Reset is off until the title is typed", await confirm.isDisabled());
      await page.locator('[data-testid="bundle-reset-type"]').fill((await getText(page, "top-bar-bundle-title")).slice(0, 9));
      check("a part of the title does not turn Reset on", await confirm.isDisabled());
      const { title } = await (await callApi(page, "GET", `/bundles/${enBundleId}`)).json();
      await page.locator('[data-testid="bundle-reset-type"]').fill(title);
      check("the whole title turns Reset on", await confirm.isEnabled());
      await takeShot("bundle-reset-window.png");
      isReset = true;
      await confirm.click();
      await page.locator('[data-testid="bundle-reset-window"]').waitFor({ state: "detached", timeout: T });
      await wait(page, "assign-asis-list");
      check("no mapping is left on the server", (await (await callApi(page, "GET", path)).json()).rows.length === 0);
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="assign-asis"] [data-state="assigned"]').length === 0, null, { timeout: T }).catch(() => undefined);
      check("the open Assign shows every paragraph as not sent", (await chips.count()) === 0, String(await chips.count()));
      await takeShot("bundle-reset-assign.png");
      await page.keyboard.press("Control+z");
      const deadline = Date.now() + T;
      while (Date.now() < deadline && (await read()) !== before) await page.waitForTimeout(100);
      isReset = (await read()) !== before;
      check("one Ctrl+Z brings back every mapping, text and mark", !isReset);
      await chips.first().waitFor({ timeout: T });
    } finally {
      if (isReset) await callApi(page, "POST", `${path}/undo`, { data: { revision: (await (await callApi(page, "GET", path)).json()).revision } });
    }
  });

  await runStep("bundles: Reset bundle down to the first reading, and Go back in the same window", {}, async ({ page, takeShot }) => {
    // 새로 만든 묶음에서 한다 - 되돌린 뒤에는 문단 조작의 되돌리기 기록이 없어 시드 묶음을 처음대로 돌려 둘 수 없다
    const title = "SYNTHETIC smoke reset";
    const bundleId = (await (await callApi(page, "POST", "/bundles", { data: { title, output_lang: "en" } })).json()).id;
    const readRevision = async () => (await (await callApi(page, "GET", `/bundles/${bundleId}`)).json()).revision;
    const readDocument = async (side) => (await (await callApi(page, "GET", `/bundles/${bundleId}/paragraphs?side=${side}`)).json()).documents[0];
    const readCounts = async () => (await callApi(page, "GET", `/bundles/${bundleId}/reset`)).json();
    const read = async () => {
      const { rows } = await (await callApi(page, "GET", `/bundles/${bundleId}/mappings`)).json();
      const { paragraphs, lines } = await readDocument("asis");
      return JSON.stringify([rows.map((row) => [row.id, row.source_id, row.target_paragraph_id, row.justification_extra]), paragraphs.map(({ id, label }) => [id, label]), lines.map((line) => [line.id, line.paragraph_id, line.hidden])]);
    };
    const edit = async (op, lineIds) => {
      const { id } = await readDocument("asis");
      const answer = await callApi(page, "POST", `/bundles/${bundleId}/paragraph-edits`, { data: { base_revision: await readRevision(), document_id: id, op, line_ids: lineIds, confirm: true, payload: {} } });
      check(`${op} is saved`, answer.ok(), (await answer.text()).slice(0, 200));
    };
    const readNumber = async (testId) => Number((await page.locator(`[data-testid="${testId}"] dd`).textContent()).replace(/\D/g, ""));
    const openWindow = async () => {
      await page.locator('[data-testid="top-bar-bundle-title"]').click();
      await wait(page, "bundle-info-reset");
      await page.locator('[data-testid="bundle-info-reset"]').click();
      await wait(page, "bundle-reset-window");
      await page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid="bundle-reset-count-mappings"] dd')?.textContent ?? ""), null, { timeout: T });
    };
    const waitClosed = () => page.locator('[data-testid="bundle-reset-window"]').waitFor({ state: "detached", timeout: T });
    try {
      const { documents } = await (await callApi(page, "GET", `/bundles/${enBundleId}/documents`)).json();
      for (const side of ["asis", "tobe"]) {
        const document = documents.find((item) => item.side === side);
        const buffer = await (await callApi(page, "GET", `/documents/${document.id}/file`)).body();
        const sent = await page.request.post(`${BASE}/api/bundles/${bundleId}/documents`, {
          headers: { "X-Dev-User": "qa.member" },
          multipart: { side, file: { name: document.file_name, mimeType: DOCX_TYPE, buffer } },
        });
        check(`the ${side} document is uploaded`, sent.status() === 201, (await sent.text()).slice(0, 200));
      }
      const [asis, tobe] = [await readDocument("asis"), await readDocument("tobe")];
      const linesOf = (document, paragraph) => document.lines.filter((line) => line.paragraph_id === paragraph.id).map((line) => line.id);
      const pickShown = (document) => document.paragraphs.filter((paragraph) => document.lines.some((line) => line.paragraph_id === paragraph.id && !line.hidden));
      const shown = pickShown(asis);
      const saved = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
        data: { revision: await readRevision(), ops: [{ op: "set", sources: [{ kind: "paragraph", id: shown[0].id }], targets: [{ kind: "paragraph", id: pickShown(tobe)[0].id }], justification_extra: "Synthetic: smoke." }] },
      });
      check("a mapping is saved", saved.ok(), (await saved.text()).slice(0, 200));
      await edit("attach_up", linesOf(asis, shown.at(-1)));
      await edit("hide", linesOf(asis, shown[1]));
      const before = await read();

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${BASE}/bundles/${bundleId}`);
      await wait(page, "top-bar-bundle-title");
      await openWindow();
      check("the first level is picked", await page.locator('[data-testid="bundle-reset-level-mappings"] input').isChecked());
      check("paragraph edits and hidden lines are among the kept", (await page.locator('[data-testid="bundle-reset-kept"] li').count()) === 5 && (await page.locator('[data-testid="bundle-reset-count-edits"]').count()) === 0);
      await page.locator('[data-testid="bundle-reset-level-edits"]').click();
      check("the second level still keeps hidden lines", (await readNumber("bundle-reset-count-edits")) > 0 && (await page.locator('[data-testid="bundle-reset-kept"] li').count()) === 4);
      await page.locator('[data-testid="bundle-reset-level-all"]').click();
      const counts = await readCounts();
      check("the last level counts edits and hidden lines as the server does", counts.hidden_lines > 0 && (await readNumber("bundle-reset-count-edits")) === counts.edits && (await readNumber("bundle-reset-count-hidden_lines")) === counts.hidden_lines, JSON.stringify(counts));
      const cut = await page.locator(".reset-count").evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
      check("no count label is wider than its tile", cut.length === 0, cut.join(", "));
      await page.locator('[data-testid="bundle-reset-type"]').fill(title);
      await takeShot("bundle-reset-all.png");
      await page.locator('[data-testid="bundle-reset-confirm"]').click();
      await waitClosed();
      const left = await readCounts();
      check("nothing is left to reset", left.mappings + left.edits + left.hidden_lines === 0, JSON.stringify(left));

      // 초기화한 뒤 한 일이 있으면 잃는 수를 보이고 한 번 더 묻는다
      await edit("hide", linesOf(await readDocument("asis"), pickShown(await readDocument("asis"))[2]));
      await openWindow();
      check("the window says what going back drops", (await getText(page, "bundle-reset-back-lost")).includes("lost: 1"), await getText(page, "bundle-reset-back-lost"));
      await page.locator('[data-testid="bundle-reset-back"]').click();
      await wait(page, "bundle-reset-back-confirm");
      await takeShot("bundle-reset-back.png");
      await page.locator('[data-testid="bundle-reset-back-confirm"]').click();
      await waitClosed();
      check("the mapping, the paragraph edits and the hidden lines are back", (await read()) === before);
      await openWindow();
      check("there is no second step back", (await page.locator('[data-testid="bundle-reset-previous"]').count()) === 0);
    } finally {
      await callApi(page, "DELETE", `/bundles/${bundleId}?revision=${await readRevision()}`);
    }
  });

  await runStep("bundles: an editor reads the members and cannot edit the bundle", { devUser: "qa.lead" }, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 720 });
    await page.goto(`${BASE}/bundles/${koBundleId}`);
    await wait(page, "bundle-members");
    await page.locator('[data-testid="top-bar-bundle-title"]').click();
    await wait(page, "bundle-info");
    check("the role reads Editor", (await getText(page, "bundle-my-role")).trim() === "Editor", await getText(page, "bundle-my-role"));
    check("the title menu has Members but no Edit bundle for an editor", (await page.locator('[data-testid="bundle-info-members"]').count()) === 1 && (await page.locator('[data-testid="bundle-info-edit"]').count()) === 0);
    check("no Reset bundle or Delete bundle for an editor", (await page.locator('[data-testid="bundle-info-reset"], [data-testid="bundle-info-delete"]').count()) === 0);
    await page.keyboard.press("Escape");
    await page.locator('[data-testid="bundle-members"]').click();
    await wait(page, "members");
    check("the list is read only", (await page.locator('[data-testid="members-add"]').count()) === 0 && (await page.locator('[data-testid^="members-remove-"]').count()) === 0);
    check("roles are plain text", (await getText(page, "members-role-qa.member")).trim() === "Owner", await getText(page, "members-role-qa.member"));
  });

  // 좁은 창(1280 아래)은 묶음 제목에 자리를 준다 - Members는 제목 메뉴에서만, AI 작업 · 공지 · 설명서 · 피드백은 ⋯ 하나로(사용자 요청 2026-12-12)
  await runStep("bundles: a narrow window folds the bar into the title panel and More", {}, async ({ page, takeShot }) => {
    await page.goto(`${BASE}/bundles/${koBundleId}`);
    await wait(page, "top-bar-more");
    for (const testId of ["bundle-members", "notice-button", "top-bar-manual", "top-bar-ai"]) {
      check(`${testId} is folded away`, (await page.locator(`[data-testid="${testId}"]`).count()) === 0);
    }
    const bar = await page.locator('[data-testid="top-bar"]').evaluate((el) => el.scrollWidth - el.clientWidth);
    check("the bar does not overflow", bar <= 0, String(bar));

    await page.locator('[data-testid="top-bar-more"]').click();
    await wait(page, "top-bar-more-menu");
    check("More lists notices and the manual", (await page.locator('[data-testid="top-bar-more-notices"]').count()) === 1 && (await page.locator('[data-testid="top-bar-more-manual"]').count()) === 1);
    await takeShot("top-bar-more.png");
    await page.locator('[data-testid="top-bar-more-notices"]').click();
    await wait(page, "notice-window");
    check("Notices in More opens the notice window", (await page.locator('[data-testid="top-bar-more-menu"]').count()) === 0);
    await page.keyboard.press("Escape");
    await page.locator('[data-testid="notice-window"]').waitFor({ state: "detached", timeout: T });

    await page.locator('[data-testid="top-bar-bundle-title"]').click();
    await wait(page, "bundle-info");
    await page.locator('[data-testid="bundle-info-members"]').click();
    await wait(page, "members");
    check("Members in the title panel opens the members window", (await page.locator('[data-testid="bundle-info"]').count()) === 0);
    await page.locator('[data-testid="members-close"]').click();
    await page.locator('[data-testid="members"]').waitFor({ state: "detached", timeout: T });

    await page.locator('[data-testid="top-bar-bundle-title"]').click();
    await page.locator('[data-testid="bundle-info-edit"]').click();
    await wait(page, "bundle-edit-window");
    check("Edit bundle in the title panel opens the edit window", (await page.locator('[data-testid="bundle-edit-title"]').inputValue()) === SEED_KO_TITLE);
    await page.locator('[data-testid="bundle-edit-cancel"]').click();
    await page.locator('[data-testid="bundle-edit-window"]').waitFor({ state: "detached", timeout: T });

    await page.goto(`${BASE}/`);
    await wait(page, "notice-button");
    check("outside a bundle the bar keeps its buttons", (await page.locator('[data-testid="top-bar-more"]').count()) === 0);
  });

  // 일부러 거절(403 · 404)을 보므로 콘솔 오류는 세지 않는다
  await runStep("bundles: no New bundle without the permission, no bundle for a non-member", { devUser: "prod.member", allowConsoleErrors: true }, async ({ page, takeShot }) => {
    await page.goto(`${BASE}/`);
    await wait(page, "bundles-empty");
    check("no New bundle button without bundle.create", (await page.locator('[data-testid="bundles-new"]').count()) === 0 && (await page.locator('[data-testid="bundles-empty-new"]').count()) === 0);
    const created = await callApi(page, "POST", "/bundles", { devUser: "prod.member", data: { title: SMOKE_TITLE, output_lang: "ko" } });
    check("the API refuses to create as well", created.status() === 403, String(created.status()));
    const read = await callApi(page, "GET", `/bundles/${koBundleId}`, { devUser: "prod.member" });
    check("a non-member gets 404 from the API", read.status() === 404, String(read.status()));
    await page.goto(`${BASE}/bundles/${koBundleId}`);
    await wait(page, "documents-missing");
    check("a bundle that cannot be opened shows no strip and no title", (await page.locator('[data-testid="stage-nav"]').count()) === 0 && (await page.locator('[data-testid="top-bar-bundle-title"]').count()) === 0);
    await takeShot("bundle-missing.png");
  });

  await runStep("bundles: v1 addresses are gone", { allowConsoleErrors: true }, async ({ page }) => {
    for (const path of [`/bundles/${koBundleId}/classify`, `/bundles/${koBundleId}/outputs`, `/bundles/${koBundleId}/history`]) {
      await page.goto(`${BASE}${path}`);
      await wait(page, "not-found");
      check(`${path} is the not-found page`, (await page.locator('[data-testid="not-found-back"]').count()) === 1);
    }
    for (const path of ["/sop/bundles", `/bundles/${koBundleId}/units`, `/bundles/${koBundleId}/ai/suggestions`]) {
      const response = await callApi(page, "GET", path);
      check(`/api${path} is 404`, response.status() === 404, String(response.status()));
    }
  });
}
