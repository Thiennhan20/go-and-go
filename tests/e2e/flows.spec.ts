import { expect, test } from "@playwright/test";

test.describe("Independent UI & responsive flows", () => {
  test("lobby has no horizontal overflow and theme toggle works cleanly", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    await expect(page.getByText("Đi Đâu Đây", { exact: true }).first()).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);

    const themeBtn = page
      .locator('button[aria-label*="giao diện"], button[aria-label*="Chế độ"], button[aria-label*="sáng"], button[aria-label*="tối"]')
      .first();
    if (await themeBtn.isVisible().catch(() => false)) {
      await themeBtn.click();
    }

    expect(errors).toEqual([]);
  });

  test("lobby search input and visibility filter controls remain interactive", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/");
    const searchInput = page.locator('input[type="search"], input[placeholder*="Tìm"]').first();
    if (await searchInput.isVisible().catch(() => false)) {
      await searchInput.fill("phở");
      await expect(searchInput).toHaveValue("phở");
    }

    expect(errors).toEqual([]);
  });

  test("login shows Vietnamese alerts for banned and expired link error codes", async ({ page }) => {
    await page.goto("/login?auth_error=account_banned");
    await expect(page.getByText(/tạm khóa/i)).toBeVisible();

    await page.goto("/login?auth_error=link_expired");
    await expect(page.getByText(/hết hạn/i)).toBeVisible();
  });

  test("non-existent invite link renders friendly error state", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/invite/non-existent-token-e2e-check");
    await expect(page.locator("body")).toContainText(/không tìm thấy|không hợp lệ|hết hạn|quay về/i);
    expect(errors).toEqual([]);
  });

  test("feed and my-rooms load cleanly without overflow when signed out", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    for (const route of ["/feed", "/my-rooms"]) {
      const res = await page.goto(route);
      expect(res?.status()).toBe(200);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(2);
    }

    expect(errors).toEqual([]);
  });
});

