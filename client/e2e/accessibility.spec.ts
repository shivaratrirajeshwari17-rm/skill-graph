import { expect, test } from "@playwright/test";

test.describe("Accessibility & responsive smoke audit", () => {
  for (const vp of [
    { name: "desktop-1280", width: 1280, height: 800 },
    { name: "mobile-375", width: 375, height: 812 },
  ]) {
    test(`Landing and Roles pass baseline a11y & no overflow (${vp.name})`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const route of ["/", "/login", "/roles"]) {
        await page.goto(route);
        await expect(page.locator("html")).toHaveAttribute("lang", "en");
        await expect(page.locator("h1")).toHaveCount(1);
        await expect(page.locator('a[href="#main-content"]')).toHaveCount(1);

        // Ensure zero horizontal overflow
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1,
        );
        expect(overflow, `Horizontal overflow detected on ${route} at ${vp.width}px`).toBe(false);

        // Every visible button must have an accessible name
        const unnamedButtons = await page.evaluate(() => {
          const btns = Array.from(document.querySelectorAll("button"));
          return btns.filter((b) => {
            const rect = b.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) return false;
            const txt = (b.textContent ?? "").trim();
            const aria = (b.getAttribute("aria-label") ?? "").trim();
            return !txt && !aria;
          }).length;
        });
        expect(unnamedButtons, `Unnamed button on ${route}`).toBe(0);
      }
    });
  }
});
