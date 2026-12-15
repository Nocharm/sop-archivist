// Smoke steps for the admin AI tab's model display names (set → the table shows it with the real model under it → a name another model already shows is refused → cleared back to the default; only with the fake AI, which lists models), the admin Updates tab (timeline heads, builds by day, overview cards, the top-bar version link; plain version without system.view), the admin Notices tab (write · Load from file with the repo draft and its overwrite prompt · edit · delete; hidden without notice.manage), the Batch jobs backups box (local: no sidecar notice; hidden without backup.manage) and the Usage tab: six counts, the two charts, the four tabs of the bottom pane and the Recording settings window (opened and closed, nothing saved), the one-page frame at 1440x900, the person window (opened from a chip, Show only this person) and the CSV export (month range, file name).
// Run through ../pw-smoke-sop.mjs (ONLY="admin:"). dev.admin is the sysadmin (system.view + permission.manage). Only reads, except the notices step, which writes one notice and deletes it again, and the AI names step, which clears the name it gave - the seed stays as it was.

import { BASE, callApi, check, runStep, wait } from "./common.mjs";

const KPI_KEYS = ["active_users", "mapping_saves", "uploads", "exports", "errors", "slow"];

export async function run() {
  // 쓴 공지는 지우고 끝낸다 - 시드 공지(일반 하나)는 건드리지 않는다
  await runStep("admin: notices write and edit", { devUser: "dev.admin" }, async ({ page }) => {
    await page.goto(`${BASE}/admin?tab=notices`);
    await wait(page, "notices-panel");
    await page.locator('[data-testid="notice-new"]').click();
    await wait(page, "notice-edit-modal");
    check("Post is off with no title", await page.locator('[data-testid="notice-save"]').isDisabled());
    // 저장소 docs/notices의 초안(첫 공지 소개) - 빈 폼이면 묻지 않고 채우고, 쓴 것이 있으면 바꾸기 전에 묻는다
    const draftItem = page.locator('[data-testid="notice-draft-menu"] [role="menuitem"][data-testid^="notice-draft-"]').first();
    await page.locator('[data-testid="notice-load"]').click();
    await draftItem.waitFor();
    await draftItem.click();
    await page.locator('[data-testid="notice-title"]:not([value=""])').waitFor();
    check("a draft fills the title and body", (await page.locator('[data-testid="notice-body-input"]').inputValue()).length > 0);
    await page.locator('[data-testid="notice-load"]').click();
    await draftItem.click();
    await wait(page, "notice-overwrite");
    await page.locator('[data-testid="notice-overwrite-cancel"]').click();
    await page.locator('[data-testid="notice-overwrite"]').waitFor({ state: "detached" });
    const title = `SMOKE notice ${Date.now()}`;
    await page.locator('[data-testid="notice-title"]').fill(title);
    await page.locator('[data-testid="notice-body-input"]').fill("**smoke** body");
    await page.locator('[data-testid="notice-preview"]').click();
    check("the preview draws Markdown", (await page.locator('[data-testid="notice-preview-body"] strong').textContent()) === "smoke");
    await page.locator('[data-testid="notice-save"]').click();
    await page.locator('[data-testid="notice-edit-modal"]').waitFor({ state: "detached" });
    const row = page.locator('[data-testid^="notice-row-"]', { hasText: title }).first();
    await row.waitFor();
    const id = (await row.getAttribute("data-testid"))?.replace("notice-row-", "") ?? "";
    check("a new notice is live", (await page.locator(`[data-testid="notice-row-${id}-status"]`).getAttribute("data-status")) === "live");

    await row.hover();
    await page.locator(`[data-testid="notice-row-${id}-edit"]`).click();
    await wait(page, "notice-edit-modal");
    check("the window opens with the saved title", (await page.locator('[data-testid="notice-title"]').inputValue()) === title);
    await page.locator('[data-testid="notice-title"]').fill(`${title} edited`);
    await page.locator('[data-testid="notice-save"]').click();
    await page.locator('[data-testid="notice-edit-modal"]').waitFor({ state: "detached" });
    await page.locator(`[data-testid="notice-row-${id}"]`, { hasText: `${title} edited` }).waitFor();

    await page.locator(`[data-testid="notice-row-${id}"]`).hover();
    await page.locator(`[data-testid="notice-row-${id}-delete"]`).click();
    await wait(page, "notice-delete");
    await page.locator('[data-testid="notice-delete-confirm"]').click();
    await page.locator(`[data-testid="notice-row-${id}"]`).waitFor({ state: "detached" });
    check("the deleted row is gone", (await page.locator(`[data-testid="notice-row-${id}"]`).count()) === 0);
  });

  await runStep("admin: updates timeline, builds, overview and the version link", { devUser: "dev.admin" }, async ({ page }) => {
    await page.goto(`${BASE}/`);
    await page.locator('a[data-testid="top-bar-version"]').click();
    await page.waitForURL("**/admin?tab=updates");
    await wait(page, "updates-timeline");
    check("three heads", (await page.locator('[data-testid^="updates-head-"]').count()) === 3);
    check("production head shows a version", /^v\d+\.\d+\.\d+$/.test((await page.locator('[data-testid="updates-head-production"] .upd-head-version').innerText()).trim()));
    check("one entry is in production", (await page.locator('.upd-item[data-status="production"]').count()) === 1);
    const builds = page.locator('details[data-testid^="updates-builds-"]').first();
    await builds.locator(":scope > summary").click();
    check("builds open grouped by day", (await builds.locator(".upd-day").count()) > 0 && (await builds.getAttribute("open")) !== null);
    check("early builds folded", (await page.locator('[data-testid="updates-early"] details').getAttribute("open")) === null);
    await page.locator('[data-testid="updates-view-overview"]').click();
    await wait(page, "updates-overview");
    check("overview shows milestone cards", (await page.locator('[data-testid^="updates-card-"]').count()) >= 2);
    check("overview has a full screen button", await page.locator('[data-testid="updates-fullscreen"]').isVisible());
  });

  await runStep("admin: updates hidden and version plain without system.view", { devUser: "qa.member" }, async ({ page }) => {
    await page.goto(`${BASE}/`);
    await wait(page, "top-bar-version");
    check("version is not a link", (await page.locator('a[data-testid="top-bar-version"]').count()) === 0);
  });

  await runStep("admin: notices hidden without notice.manage", { devUser: "prod.member" }, async ({ page }) => {
    await page.goto(`${BASE}/admin?tab=notices`);
    await wait(page, "admin-tab-batch");
    check("no Notices tab for system.view only", (await page.locator('[data-testid="admin-tab-notices"]').count()) === 0);
  });

  // 로컬 backend는 APP_BACKUP_DIR이 비어 사이드카가 없다 - 상자는 안내만, 지금 백업 단추는 없다(dev.admin은 sysadmin이라 backup.manage)
  await runStep("admin: batch backups notice", { devUser: "dev.admin" }, async ({ page }) => {
    await page.goto(`${BASE}/admin?tab=batch`);
    await wait(page, "backups-panel");
    await wait(page, "backups-unavailable");
    check("no Back up now without a sidecar", (await page.locator('[data-testid="backups-run"]').count()) === 0);
    check("the batch job list still shows", (await page.locator('[data-testid="batch-runs-panel"]').count()) === 1);
  });

  // system.view만 가진 사람은 실행 기록만 - 백업 상자는 그리지 않는다
  await runStep("admin: batch backups hidden without backup.manage", { devUser: "prod.member" }, async ({ page }) => {
    await page.goto(`${BASE}/admin?tab=batch`);
    await wait(page, "batch-runs-panel");
    check("no backups box for system.view only", (await page.locator('[data-testid="backups-panel"]').count()) === 0);
  });

  // 모델 보일 이름(사용자 결정 2026-12-14) - 가짜 AI가 켜진 개발 스택에서만(모델 목록이 있어야 한다). 준 이름은 끝에 지운다.
  // 목록은 이 묶음 맨 앞에서 한 번 읽는다(브라우저 없이) - 단계는 하나라 ONLY_FAILED로 다시 돌아도 같은 판정을 거친다
  const SKIP_NAMES = "SKIP admin: AI model display names - no chat model is listed (start the fake AI and point AI_BASE_URL at it)";
  const listed = await fetch(`${BASE}/api/admin/ai/models`, { headers: { "X-Dev-User": "dev.admin" } }).then(
    async (response) => (response.status === 200 ? ((await response.json()).models ?? []) : []),
    () => [],
  );
  // 다른 모델이 이미 보이는 이름은 서버가 409로 거절한다 - 단계가 그 거절을 만들 때(모델이 둘 이상)만 그 한 번을 콘솔 오류에서 뺀다
  const takenName = listed.length > 1 ? [{ method: "PUT", path: /^\/api\/admin\/ai\/models\//, status: 409, count: 1 }] : [];
  await runStep("admin: AI model display names", { devUser: "dev.admin", expectedFailedRequests: takenName }, async ({ page }) => {
    const models = listed;
    if (models.length === 0) {
      console.log(SKIP_NAMES);
      return;
    }
    const target = models[models.length - 1];
    const isMulti = new Set(models.map((model) => model.endpoint)).size > 1;
    const realId = isMulti ? `${target.endpoint} / ${target.model}` : target.model;
    const name = "Smoke short";
    const cell = `[data-testid="ai-model-name-${target.selector}"]`;
    const input = page.locator(`[data-testid="ai-model-name-input-${target.selector}"]`);
    const idText = page.locator(`[data-testid="ai-model-id-${target.selector}"]`);
    try {
      await page.goto(`${BASE}/admin?tab=ai`);
      await wait(page, "ai-models-table");
      // 이름 없는 줄은 예전처럼 실제 모델을 읽을 수 있는 글로 보인다(흐린 자리표시가 아니다) - 이름 칸은 연필로 연다
      check(
        "an unnamed model shows its real name as plain text",
        (await idText.innerText()) === realId && (await idText.getAttribute("data-main")) === "" && (await input.count()) === 0,
        `${await idText.innerText()} / ${realId}`,
      );

      await page.locator(cell).hover();
      await page.locator(`[data-testid="ai-model-rename-${target.selector}"]`).click();
      await input.waitFor();
      check("the pencil opens the name field with the focus in it", await input.evaluate((el) => el === document.activeElement));
      await input.fill(`  ${name}  `);
      await input.press("Enter");
      await page.locator(`${cell}[data-named]`).waitFor({ timeout: 15000 });
      check("the table shows the display name", (await input.inputValue()) === name, await input.inputValue());
      check("the real model stays visible under the name", (await idText.innerText()) === realId && (await idText.getAttribute("data-main")) === null);
      const user = await (await callApi(page, "GET", "/ai/models")).json();
      const seen = user.models?.find((model) => model.selector === target.selector);
      check("the people's list carries the name and the same selector", seen === undefined || seen.display_name === name, JSON.stringify(seen));

      // 다른 모델이 이름 없이 보이는 글과 같은 이름은 받지 않는다 - 칸은 저장된 이름으로 돌아가고 그 줄 아래 까닭, 그 칸을 다시 고치면 걷힌다
      if (models.length > 1) {
        const other = models[0];
        await input.click();
        await input.fill(isMulti ? `${other.endpoint} / ${other.model}` : other.model);
        await input.press("Enter");
        await wait(page, `ai-model-name-error-${target.selector}`);
        const refusal = await page.locator(`[data-testid="ai-model-name-error-${target.selector}"]`).innerText();
        check("a name another model already shows is refused in plain words", refusal.includes("Another model already shows as") && !refusal.includes("409"), refusal);
        check("the field goes back to the saved name", (await input.inputValue()) === name, await input.inputValue());
        await input.click();
        await input.press("End");
        await input.press("Space");
        await page.locator(`[data-testid="ai-model-name-error-${target.selector}"]`).waitFor({ state: "detached" });
        check("editing the field again takes the refusal away", true);
        await input.press("Escape");
      }

      await input.click();
      await input.fill("");
      await input.press("Enter");
      await page.locator(`${cell}:not([data-named])`).waitFor({ timeout: 15000 });
      check("clearing the name goes back to the real name", (await input.count()) === 0 && (await idText.innerText()) === realId && (await idText.getAttribute("data-main")) === "");
    } finally {
      await callApi(page, "PUT", `/admin/ai/models/${encodeURIComponent(target.selector)}`, { devUser: "dev.admin", data: { display_name: null } });
    }
  });

  // 쓰는 모델도 바로 끈다(사용자 결정 2026-12-16) - 끄기 전에 대신 답할 모델을 보이고, 끄면 "관리자가 끔" · 기능별 표의 대신 답함 · 기록 한 줄.
  // 모델이 둘 이상일 때만(가짜 AI의 fake · fake-b). 끝에 다시 켠다
  await runStep("admin: AI model switched off while in use", { devUser: "dev.admin" }, async ({ page }) => {
    const models = listed;
    if (models.length < 2) {
      console.log("SKIP admin: AI model switch - needs two chat models (the fake AI lists fake and fake-b)");
      return;
    }
    const target = models[0]; // 기본 모델 - 지정 없는 기능이 모두 쓴다
    const box = page.locator(`[data-testid="ai-model-enabled-${target.selector}"]`);
    const state = page.locator(`[data-testid="ai-model-state-${target.selector}"]`);
    const restore = async () => {
      for (const model of models) await callApi(page, "PUT", `/admin/ai/models/${encodeURIComponent(model.selector)}`, { devUser: "dev.admin", data: { is_enabled: true } });
    };
    try {
      await restore(); // 앞 단계 · 주기 점검이 꺼 둔 모델이 있어도 둘 다 켠 채로 시작한다
      await page.goto(`${BASE}/admin?tab=ai`);
      await wait(page, "ai-models-table");
      check("the model in use can be switched (the box is not locked)", await box.isEnabled());
      await box.click({ force: true });
      await wait(page, "ai-model-off");
      const standIn = await page.locator('[data-testid="ai-model-off-stand-in"]').innerText();
      check("the question names the model that answers instead", standIn.includes(models[1].model), standIn);
      await page.locator('[data-testid="ai-model-off-confirm"]').click();
      await page.locator(`[data-testid="ai-model-state-${target.selector}"][data-state="admin"]`).waitFor({ timeout: 15000 });
      // 상태 칩은 대문자로 그려진다(.schip) - 글자만 견준다
      check("the row says an admin switched it off", (await state.innerText()).toLowerCase().includes("off - by an admin"), await state.innerText());
      await wait(page, "ai-feature-switched-section_rank");
      const note = await page.locator('[data-testid="ai-feature-switched-section_rank"]').innerText();
      check("the feature keeps its choice and names the stand-in", note.includes(target.model) && note.includes(models[1].model), note);
      const first = page.locator('[data-testid="ai-event"]').first();
      check("the history gains a line", (await first.innerText()).includes(target.model) && (await first.getAttribute("data-on")) === null, await first.innerText());
      const mine = await (await callApi(page, "GET", "/ai/models")).json();
      check("people no longer see the model, and features point at the stand-in", !mine.models.some((model) => model.selector === target.selector) && mine.features.section_rank === models[1].selector, JSON.stringify(mine.features));

      await box.click({ force: true }); // 다시 켜기는 묻지 않는다
      await page.locator(`[data-testid="ai-model-state-${target.selector}"][data-state="on"]`).waitFor({ timeout: 15000 });
      check("switching it back on needs no question", (await page.locator('[data-testid="ai-model-off"]').count()) === 0);
      check("the feature goes back to its own model", (await page.locator('[data-testid="ai-feature-switched-section_rank"]').count()) === 0);
    } finally {
      await restore();
    }
  });

  await runStep("admin: usage tab", { devUser: "dev.admin" }, async ({ page }) => {
    await page.goto(`${BASE}/admin?tab=usage`);
    await wait(page, "usage-kpis");
    const tiles = await page.locator('[data-testid^="usage-kpi-"]:not([data-testid$="-delta"])').evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
    check("six counts", KPI_KEYS.every((key) => tiles.includes(`usage-kpi-${key}`)) && tiles.length === KPI_KEYS.length, tiles.join(","));
    check("both charts show", (await page.locator('[data-testid="usage-daily"]').isVisible()) && (await page.locator('[data-testid="usage-features"]').isVisible()));
    // 앞 요청들이 기록돼 오늘 활동한 사람이 적어도 하나(지금 이 사람)
    check("today counts the viewer", Number(await page.locator('[data-testid^="usage-daily-"]').last().getAttribute("data-value")) >= 1);

    // 아래 판은 탭 넷 - 처음은 People
    await page.locator('[data-testid="usage-people-table"], [data-testid="usage-people-empty"]').first().waitFor();
    await page.locator('[data-testid="usage-tables-tab-bundles"]').click();
    await page.locator('[data-testid="usage-bundles-table"], [data-testid="usage-bundles-empty"]').first().waitFor();
    await page.locator('[data-testid="usage-logs-tab-problems"]').click();
    await page.locator('[data-testid="usage-requests-table"], [data-testid="usage-requests-empty"]').first().waitFor();
    if ((await page.locator('[data-testid="usage-requests-table"]').count()) > 0) {
      check("errors and slow requests group by day", (await page.locator('[data-testid^="usage-requests-table-group-"]').count()) >= 1);
    }
    await page.locator('[data-testid="usage-logs-tab-writes"]').click();
    await page.locator('[data-testid="usage-writes-table"], [data-testid="usage-writes-empty"]').first().waitFor();
    check("all four tabs open", (await page.locator('[data-testid="usage-logs-tab-writes"]').getAttribute("aria-selected")) === "true");
    // 기능 그림과 일별 그림은 같은 높이(한 줄에 설 때 빈 곳이 없게)
    const [daily, features] = await Promise.all(["usage-daily", "usage-features"].map((id) => page.locator(`[data-testid="${id}"]`).boundingBox()));
    check("the two charts are as tall as each other", daily !== null && features !== null && (daily.y !== features.y || Math.abs(daily.height - features.height) < 1), `${daily?.height} / ${features?.height}`);

    await page.locator('[data-testid="usage-recording-open"]').click();
    await wait(page, "usage-recording");
    check("the settings window lists the three groups", (await page.locator('[data-testid^="usage-recording-"][data-testid$="problems"], [data-testid="usage-recording-write"], [data-testid="usage-recording-read"]').count()) >= 3);
    await page.locator('[data-testid="usage-recording-cancel"]').click();
    await page.locator('[data-testid="usage-recording"]').waitFor({ state: "detached" });
    check("the settings window closes without saving", (await page.locator('[data-testid="usage-off-band"]').count()) === 0);
  });

  await runStep("admin: usage fits one screen", { devUser: "dev.admin" }, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/admin?tab=usage`);
    await wait(page, "usage-kpis");
    // 피드백 단추는 서버에 FEEDBACK_URL이 있을 때만 상단 막대에 선다
    const feedbackUrl = await page.evaluate(() => fetch("/api/me", { headers: { "X-Dev-User": "dev.admin" } }).then((response) => response.json()).then((me) => me.feedback_url ?? null));
    check("the feedback button sits beside the manual only when a feedback page is set", (await page.locator('[data-testid="top-bar-feedback"]').count()) === (feedbackUrl ? 1 : 0), String(feedbackUrl));
    await page.locator('[data-testid="usage-people-table"], [data-testid="usage-people-empty"]').first().waitFor();
    const overflow = await page.evaluate(() => [...document.querySelectorAll("*")].filter((node) => node.scrollHeight > node.clientHeight + 1 && getComputedStyle(node).overflowY === "auto" && !node.classList.contains("adm-usage-scroll")).map((node) => node.dataset.testid ?? node.className.toString().slice(0, 40)));
    check("no page scroll at 1440x900 - only the pane lists scroll", overflow.length === 0, overflow.join(","));
    const [daily, features] = await Promise.all(["usage-daily", "usage-features"].map((id) => page.locator(`[data-testid="${id}"]`).boundingBox()));
    check("side by side, the two charts are as tall as each other", daily !== null && features !== null && daily.y === features.y && Math.abs(daily.height - features.height) < 1, `${daily?.height} / ${features?.height}`);
    // 기능이 여덟을 넘을 때만 모두 보기가 있다(시드는 그날의 요청에 따라 다르다)
    if ((await page.locator('[data-testid="usage-features-more"]').count()) > 0) {
      await page.locator('[data-testid="usage-features-more"]').click();
      check("Show all lets the page grow", (await page.locator('[data-testid="usage-panel"]').getAttribute("data-grow")) === "");
    }
  });

  await runStep("admin: usage person window", { devUser: "dev.admin" }, async ({ page }) => {
    await page.goto(`${BASE}/admin?tab=usage`);
    await wait(page, "usage-kpis");
    const chip = page.locator('[data-testid="usage-people-table"] [data-testid^="usage-person-chip-"]').first();
    if ((await chip.count()) === 0) {
      check("no people yet - nothing to open", (await page.locator('[data-testid="usage-people-empty"]').count()) === 1);
      return;
    }
    const loginId = (await chip.getAttribute("data-testid")).replace("usage-person-chip-", "");
    await chip.click();
    await wait(page, "usage-person-card");
    check("the window shows the login it was opened for", (await page.locator('[data-testid="usage-person-card-login"]').innerText()) === loginId, loginId);
    check("the window carries this period's numbers", (await page.locator('[data-testid="usage-person-card-stats"]').count()) === 1);
    check("chat opens the in-house messenger", ((await page.locator('[data-testid="usage-person-card-chat"]').getAttribute("href")) ?? "").startsWith("mysingleim://"));
    await page.locator('[data-testid="usage-person-card-only"]').click();
    await page.locator('[data-testid="usage-person-card"]').waitFor({ state: "detached" });
    // 다시 받는 동안은 지난 표가 흐리게 남는다(data-stale) - 새 표가 설 때까지 기다린다
    await page.locator('[data-testid="usage-people"]:not([data-stale])').waitFor();
    const chips = page.locator('[data-testid="usage-people-table"] [data-testid^="usage-person-chip-"]');
    check("Show only this person narrows the page to them", (await chips.count()) === 1 && (await chips.first().getAttribute("data-testid")) === `usage-person-chip-${loginId}`, String(await chips.count()));
  });

  await runStep("admin: usage CSV export", { devUser: "dev.admin" }, async ({ page }) => {
    await page.goto(`${BASE}/admin?tab=usage`);
    await wait(page, "usage-kpis");
    await page.locator('[data-testid="usage-export-open"]').click();
    await wait(page, "usage-export");
    const months = await page.locator('[data-testid="usage-export-to"]').innerText();
    const thisMonth = months.trim();
    // 끝 달을 한 달 앞으로 - 시작 달이 끝 달보다 뒤가 되어 받기가 꺼진다
    await page.locator('[data-testid="usage-export-to"]').click();
    const options = page.locator('[data-testid^="usage-export-to-option-"]');
    const earlier = (await options.nth(1).getAttribute("data-testid")).replace("usage-export-to-option-", "");
    await options.nth(1).click();
    check("Download is off while the start month is after the end month", await page.locator('[data-testid="usage-export-download"]').isDisabled(), `${thisMonth} > ${earlier}`);
    await page.locator('[data-testid="usage-export-to"]').click();
    await page.locator(`[data-testid="usage-export-to-option-${thisMonth}"]`).click();
    await page.locator('[data-testid="usage-export-kind-people"]').check();
    const download = page.waitForEvent("download");
    await page.locator('[data-testid="usage-export-download"]').click();
    const file = await download;
    check("the file is named for the kind and months", file.suggestedFilename() === `usage-people-${thisMonth}_${thisMonth}.csv`, file.suggestedFilename());
    await page.locator('[data-testid="usage-export"]').waitFor({ state: "detached" });
    check("the window closes after the download", (await page.locator('[data-testid="usage-export"]').count()) === 0);
  });
}
