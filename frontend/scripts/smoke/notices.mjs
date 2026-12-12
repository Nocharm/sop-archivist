// Smoke steps for the top-bar megaphone: an important notice opens by itself once (then no window and no dot for it, and the admin
// list counts the reader), and the megaphone opens the window with the seed notice. The notice is made through the API and always
// deleted again - the seed (one normal notice) stays as it was. "No auto-open on refetch" is pinned by notices-model.test.ts.
// Run through ../pw-smoke-sop.mjs (ONLY="notices:").

import { BASE, callApi, check, runStep, wait } from "./common.mjs";

const SEED_NOTICE_TITLE = "SYNTHETIC 공지 — 시연";

export async function run() {
  await runStep("notices: important opens once", { devUser: "qa.member" }, async ({ page }) => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
    const created = await callApi(page, "POST", "/admin/notices", {
      devUser: "dev.admin",
      data: { title: `SMOKE important ${Date.now()}`, body_md: "[manual](/manual#notices)", importance: "important", start_date: today, end_date: null, draft_file: null },
    });
    check("the important notice is made", created.status() === 201, String(created.status()));
    const { id } = await created.json();
    try {
      await page.goto(`${BASE}/`);
      await wait(page, "notice-window");
      check("the new notice is picked", (await page.locator(`[data-testid="notice-item-${id}"]`).getAttribute("aria-current")) === "true");
      check("app links in a notice open a new tab", (await page.locator('[data-testid="notice-body-text"] a[href="/manual#notices"]').getAttribute("target")) === "_blank");
      await page.keyboard.press("Escape");
      await page.locator('[data-testid="notice-window"]').waitFor({ state: "detached" });

      await page.reload();
      await wait(page, "notice-button");
      // 확성기가 켜지면 응답이 온 것 - 그 뒤에도 창이 없어야 한다
      await page.locator('[data-testid="notice-button"]:not([disabled])').waitFor();
      check("no window on the next load", (await page.locator('[data-testid="notice-window"]').count()) === 0);
      await page.locator('[data-testid="notice-button"]').click();
      await wait(page, "notice-window");
      check("the read notice has no dot", (await page.locator(`[data-testid="notice-item-${id}"]`).getAttribute("data-read")) === "true");

      const managed = await (await callApi(page, "GET", "/admin/notices", { devUser: "dev.admin" })).json();
      const row = managed.find((item) => item.id === id);
      check("the admin list counts the reader", row?.read_count === 1, JSON.stringify(row && { read: row.read_count, visitors: row.visitor_count }));
    } finally {
      await callApi(page, "DELETE", `/admin/notices/${id}`, { devUser: "dev.admin" });
    }
  });

  await runStep("notices: button opens the window", { devUser: "qa.member" }, async ({ page }) => {
    await page.goto(`${BASE}/`);
    await page.locator('[data-testid="notice-button"]:not([disabled])').waitFor();
    check("the seed notice is not opened by itself", (await page.locator('[data-testid="notice-window"]').count()) === 0);
    await page.locator('[data-testid="notice-button"]').click();
    await wait(page, "notice-window");
    check("the seed notice shows", (await page.locator('[data-testid="notice-body"]').innerText()).includes(SEED_NOTICE_TITLE));
  });
}
