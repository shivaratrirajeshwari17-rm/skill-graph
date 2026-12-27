import path from "node:path";
import { expect, test } from "@playwright/test";

const SAMPLE_PDF = path.resolve(
  import.meta.dirname,
  "../../evaluation/resumes/test/res-test-01.pdf",
);

test("core flow: register -> onboarding -> PDF upload -> review -> rate -> gap analysis", async ({
  page,
}) => {
  const uniqueEmail = `e2e-${Date.now()}@example.com`;

  // 1. Landing -> Register
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Know your exact skill gaps/i })).toBeVisible();
  await page.getByRole("link", { name: /Create free account/i }).click();

  await page.getByLabel("Full name").fill("Playwright Tester");
  await page.getByLabel("Email").fill(uniqueEmail);
  await page.getByLabel("Password").fill("StrongPassword123!");
  await page.getByRole("button", { name: "Create account" }).click();

  // 2. Onboarding
  await expect(page.getByRole("heading", { name: /Set up your target/i })).toBeVisible();
  await page.getByLabel("Target role").selectOption("backend-engineer");
  await page.getByLabel("Weekly study hours").fill("10");
  await page.getByRole("button", { name: /Continue to Resume Upload/i }).click();

  // 3. Resume Upload with explicit consent
  await expect(page.getByRole("heading", { name: "Upload Resume" })).toBeVisible();
  await page.getByLabel("Resume PDF file").setInputFiles(SAMPLE_PDF);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /Parse & Review Skills/i }).click();

  // 4. Skill Review + Evidence drawer + Confirm
  await expect(page.getByRole("heading", { name: /Review Extracted Skills/i })).toBeVisible({
    timeout: 45_000,
  });
  await page.getByRole("button", { name: "Evidence" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: /Close evidence drawer/i }).click();

  await page.getByRole("button", { name: /Confirm Reviewed Skills/i }).click();

  // 5. My Skills (verify provisional prompt appears)
  await expect(page.getByRole("heading", { name: "My Skills" })).toBeVisible();
  await expect(page.getByText(/Provisional — please rate/i).first()).toBeVisible();

  // 6. Run Gap Analysis and expand "How was this calculated?"
  await page.getByRole("link", { name: /Run Gap Analysis/i }).click();
  await expect(page.getByRole("heading", { name: "Gap Analysis" })).toBeVisible();
  await page.getByLabel("Target role").selectOption("backend-engineer");
  await page.getByRole("button", { name: "Run Analysis" }).click();

  await expect(page.getByRole("button", { name: /How was this calculated/i })).toBeVisible();
  await page.getByRole("button", { name: /How was this calculated/i }).click();
  await expect(page.getByText(/dataset: 1.0.0/i)).toBeVisible();
  await expect(page.getByText(/not a hiring guarantee/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Skill Gap Breakdown/i })).toBeVisible();
});
