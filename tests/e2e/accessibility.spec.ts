import { expect, test } from "@playwright/test";

test.describe("responsive & keyboard basics", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel(/Email/).fill(`a11y-${Date.now()}@example.com`);
    await page.getByLabel(/Password/).fill("password123");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL(/\/profile|\/genie/);
  });

  test("mobile viewport has no horizontal overflow on genie/cart/menu pages", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/genie", "/cart", "/restaurants/R001", "/orders"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
    }
  });

  test("keyboard: skip through form controls and submit with Enter", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/Email/).focus();
    await page.keyboard.type("nobody@example.com");
    await page.keyboard.press("Tab");
    await page.keyboard.type("password123");
    await page.keyboard.press("Tab"); // Show password toggle
    await page.keyboard.press("Tab"); // Log in submit button
    const submit = page.getByRole("button", { name: "Log in" });
    await expect(submit).toBeFocused();
    await page.keyboard.press("Enter");
    // Invalid credentials show a safe error, proving the form submitted via keyboard only.
    await expect(page.getByText(/Invalid email or password/i)).toBeVisible();
  });

  test("voice input degrades honestly when speech recognition is unavailable", async ({ page }) => {
    await page.goto("/genie");
    await page.getByRole("button", { name: "Start voice input" }).click();
    await expect(page.getByText(/Voice input isn't supported in this browser|Listening/)).toBeVisible();
    // The transcript is only ever placed in the editable input; nothing is sent automatically.
    await expect(page.getByLabel("Message Genie")).toBeVisible();
  });

  test("genie controls have accessible names", async ({ page }) => {
    await page.goto("/genie");
    await expect(page.getByLabel("Message Genie")).toBeVisible();
    await expect(page.getByRole("button", { name: "New chat" })).toBeVisible();
  });
});
