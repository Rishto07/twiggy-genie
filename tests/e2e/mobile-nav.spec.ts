import { expect, test } from "@playwright/test";

const MOBILE_AND_TABLET_WIDTHS = [320, 375, 390, 430, 600, 768, 820];
const DESKTOP_WIDTHS = [860, 1024, 1440];
const NAV_LABELS = ["Home", "Genie", "Restaurants", "Cart", "Orders", "Profile"];

test.describe("mobile & tablet navigation drawer regression", () => {
  test("unauthenticated drawer covers viewport, traps focus, scrolls, closes, and navigates across breakpoints", async ({
    page,
  }) => {
    for (const width of MOBILE_AND_TABLET_WIDTHS) {
      const height = width <= 390 ? 740 : 844;
      await page.setViewportSize({ width, height });
      await page.goto("/", { waitUntil: "domcontentloaded" });

      const hamburger = page.getByRole("button", { name: "Open navigation menu" });
      await expect(hamburger).toBeVisible();
      await hamburger.click();

      const backdrop = page.locator(".drawer-backdrop");
      const panel = page.locator("#mobile-nav-drawer");
      await expect(backdrop).toBeVisible();
      await expect(panel).toBeVisible();

      // Rendered through a portal directly under document.body (not trapped inside .site-header).
      const isDirectBodyChild = await backdrop.evaluate((el) => el.parentElement === document.body);
      expect(isDirectBodyChild, `width ${width}: backdrop must be mounted directly on document.body`).toBe(true);

      // Covers complete viewport.
      const box = await backdrop.boundingBox();
      expect(box, `width ${width}: backdrop bounding box`).not.toBeNull();
      expect(Math.abs(box!.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(box!.y)).toBeLessThanOrEqual(1);
      expect(box!.width).toBeGreaterThanOrEqual(width - 1);
      expect(box!.height).toBeGreaterThanOrEqual(height - 1);

      const panelBox = await panel.boundingBox();
      expect(panelBox, `width ${width}: panel bounding box`).not.toBeNull();
      expect(panelBox!.height).toBeGreaterThanOrEqual(height - 1);

      // Background scrolling locked while open.
      const overflowWhileOpen = await page.evaluate(() => ({
        body: getComputedStyle(document.body).overflow,
        html: getComputedStyle(document.documentElement).overflow,
      }));
      expect(overflowWhileOpen.body).toBe("hidden");
      expect(overflowWhileOpen.html).toBe("hidden");

      // Focus moves inside the drawer to the close button.
      const closeBtn = page.getByRole("button", { name: "Close navigation menu" });
      await expect(closeBtn).toBeFocused();

      // All nav links and auth CTAs are reachable inside the drawer.
      const drawerNav = panel.getByRole("navigation", { name: "Mobile navigation" });
      for (const label of NAV_LABELS) {
        const link = drawerNav.getByRole("link", { name: new RegExp(`^${label}\\b`) });
        await link.scrollIntoViewIfNeeded();
        await expect(link).toBeVisible();
      }
      const createAccountLink = panel.getByRole("link", { name: "Create account" });
      await createAccountLink.scrollIntoViewIfNeeded();
      await expect(createAccountLink).toBeVisible();

      const loginLink = panel.getByRole("link", { name: "Log in" });
      await loginLink.scrollIntoViewIfNeeded();
      await expect(loginLink).toBeVisible();

      // Escape closes drawer and restores focus to hamburger button.
      await page.keyboard.press("Escape");
      await expect(backdrop).toBeHidden();
      await expect(hamburger).toBeFocused();

      // Scroll lock released after closing.
      const overflowAfterClose = await page.evaluate(() => getComputedStyle(document.body).overflow);
      expect(overflowAfterClose).not.toBe("hidden");
    }
  });

  test("active route click, backdrop click, route navigation, and resize to desktop close drawer", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const hamburger = page.getByRole("button", { name: "Open navigation menu" });
    const backdrop = page.locator(".drawer-backdrop");
    const panel = page.locator("#mobile-nav-drawer");

    // 1. Clicking the currently active route link closes the drawer.
    await hamburger.click();
    await expect(panel).toBeVisible();
    await panel.getByRole("link", { name: "Home", exact: true }).click();
    await expect(backdrop).toBeHidden();

    // 2. Clicking the backdrop closes the drawer.
    await hamburger.click();
    await expect(backdrop).toBeVisible();
    await page.mouse.click(12, 420);
    await expect(backdrop).toBeHidden();

    // 3. Resizing from mobile/tablet to desktop closes the drawer automatically.
    await hamburger.click();
    await expect(backdrop).toBeVisible();
    await page.setViewportSize({ width: 860, height: 800 });
    await expect(backdrop).toBeHidden();

    // 4. Desktop breakpoint displays primary nav and hides mobile hamburger.
    for (const width of DESKTOP_WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
      await expect(hamburger).toBeHidden();
    }

    // 5. Clicking a non-active route link navigates and closes the drawer.
    await page.setViewportSize({ width: 390, height: 844 });
    await hamburger.click();
    await panel.getByRole("link", { name: "Restaurants", exact: true }).click();
    await page.waitForURL(/\/restaurants/);
    await expect(backdrop).toBeHidden();
  });

  test("authenticated state shows signed-in email, cart badge, and log out button in drawer", async ({
    page,
  }) => {
    await page.route("**/api/auth/me", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ user: { email: "verify@twiggy.test" } }),
      });
    });
    await page.route("**/api/cart", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [{ quantity: 2 }] }),
      });
    });

    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto("/", { waitUntil: "networkidle" });

    await page.getByRole("button", { name: "Open navigation menu" }).click();
    const panel = page.locator("#mobile-nav-drawer");
    await expect(panel).toBeVisible();
    await expect(panel.getByText("Signed in as verify@twiggy.test")).toBeVisible();
    await expect(panel.getByRole("button", { name: "Log out" })).toBeVisible();
    await expect(panel.locator(".cart-count")).toHaveText("2");
  });
});
