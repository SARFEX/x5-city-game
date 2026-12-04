import { expect, type Locator, test } from "@playwright/test";
import { chooseStop } from "./city-controls";

const durationText = /^\d+ мин(?: \d+ с)?$/;

async function previewArrival(status: Locator): Promise<string> {
  await expect(status).toHaveText(/^Прибытие в \d{2}:\d{2}:\d{2}$/);
  return (await status.textContent())?.slice(-8) ?? "";
}

test("превью и полная поездка используют одно время прибытия", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto("/");
  const canvas = page.locator("#game canvas");
  const status = page.getByRole("status");
  const time = page.locator("#city-time");
  const chooser = page.getByRole("button", { name: "Куда едем?" });
  await expect(canvas).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByRole("button", { name: "Поехать" })).toBeHidden();
  await chooseStop(page, "pavel");
  await expect(
    page.getByRole("heading", { name: "Павел Ильич" }),
  ).toBeVisible();
  await expect(time).toHaveText("15:40");
  await expect(page.locator("#trip-minutes")).toHaveText(durationText);
  const eta = await previewArrival(status);
  await expect(page.getByRole("button", { name: "Поехать" })).toHaveText(
    `Поехать · к ${eta.slice(0, 5)}`,
  );
  const zoomIn = page.getByRole("button", { name: "Приблизить" });
  await expect(zoomIn).toBeHidden();
  await page.locator("#shift-menu summary").press("Enter");
  await zoomIn.press("Enter");
  await zoomIn.press("Escape");
  await expect(zoomIn).toBeHidden();
  await page.getByRole("button", { name: "К машине" }).tap();
  await expect(time).toHaveText("15:40");
  await expect(status).toHaveText(`Прибытие в ${eta}`);

  await page.getByRole("button", { name: "Поехать" }).tap();
  await expect(chooser).toBeHidden();
  await expect(time).not.toHaveText("15:40");
  await expect(time).not.toHaveAttribute("datetime", eta);
  await expect(chooser).toBeHidden();
  await expect(status).toHaveText("Прибыли · Павел Ильич", { timeout: 25_000 });
  await expect(time).toHaveAttribute("datetime", eta);
  await expect(page.getByRole("button", { name: "Поехать" })).toBeHidden();
  expect(errors).toEqual([]);
});

test("пропуск проезда применяет только одну поездку и оставляет машину у дома", async ({
  page,
}) => {
  await page.goto("/");
  await chooseStop(page, "pavel");
  const time = page.locator("#city-time");
  const status = page.getByRole("status");
  const eta = await previewArrival(status);
  const duration = (await page.locator("#trip-minutes").textContent()) ?? "";
  expect(duration).toMatch(durationText);
  const depart = page.locator("#depart");
  await depart.tap();
  await depart.dispatchEvent("click");
  const lifecycle = await page.context().newCDPSession(page);
  await lifecycle.send("Page.setWebLifecycleState", { state: "frozen" });
  await lifecycle.send("Page.setWebLifecycleState", { state: "active" });
  await page.getByRole("button", { name: "Пропустить поездку" }).tap();
  await expect(time).toHaveAttribute("datetime", eta);
  await expect(page.locator("#car-location")).toHaveText("Павел Ильич");
  await expect(
    page.getByRole("button", { name: "Пропустить поездку" }),
  ).toBeHidden();
  await chooseStop(page, "warehouse");
  await expect(page.locator("#trip-minutes")).toHaveText(duration);
  const returnEta = await previewArrival(status);
  expect(returnEta > eta).toBe(true);
  await expect(time).toHaveAttribute("datetime", eta);
});

test("уменьшенное движение завершает тот же проезд", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await chooseStop(page, "pavel");
  const eta = await previewArrival(page.getByRole("status"));
  await page.getByRole("button", { name: "Поехать" }).click();
  await expect(page.getByRole("status")).toHaveText("Прибыли · Павел Ильич");
  await expect(page.locator("#city-time")).toHaveAttribute("datetime", eta);
  await expect(
    page.getByRole("button", { name: "Пропустить поездку" }),
  ).toBeHidden();
});

test("Стоп фиксирует частичное время и позволяет поехать с дороги к другой цели", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  await chooseStop(page, "pavel");
  const time = page.locator("#city-time");
  const status = page.getByRole("status");
  const depart = page.getByRole("button", { name: "Поехать" });
  const stop = page.getByRole("button", { name: "Стоп", exact: true });
  const skip = page.getByRole("button", { name: "Пропустить поездку" });
  await depart.tap();
  await expect(time).toHaveText(/^15:4[4-9]$/, { timeout: 10_000 });
  // Dispatch all three commands in one browser task so the brake cannot finish between clicks.
  await stop.evaluate((button) => {
    if (!(button instanceof HTMLButtonElement))
      throw new Error("Кнопка «Стоп» недоступна");
    button.click();
    button.click();
    document.querySelector<HTMLButtonElement>("#skip-drive")?.click();
  });
  await expect(status).toHaveText(/^Остановились · В пути \d+ мин/);
  await expect(page.locator("#car-location")).toHaveText("На дороге");
  await expect(time).toHaveText(/^15:[45]\d$/);
  await expect(page.getByRole("button", { name: "Куда едем?" })).toBeFocused();
  await expect(page.locator("#trip-duration")).toBeHidden();
  await expect(stop).toBeHidden();
  await expect(skip).toBeHidden();

  const stoppedAt = await time.getAttribute("datetime");
  await chooseStop(page, "warehouse");
  await expect(page.locator("#trip-minutes")).toHaveText(durationText);
  const eta = await previewArrival(status);
  await page.getByRole("button", { name: "К машине" }).tap();
  expect(await time.getAttribute("datetime")).toBe(stoppedAt);
  await depart.tap();
  await skip.tap();
  await expect(status).toHaveText("Прибыли · Склад X5");
  await expect(time).toHaveAttribute("datetime", eta);
  expect(errors).toEqual([]);
});

test("повторные остановки и осмотр другого маршрута сохраняют исходное ETA", async ({
  page,
}) => {
  await page.goto("/");
  await chooseStop(page, "pavel");
  const status = page.getByRole("status");
  const time = page.locator("#city-time");
  const depart = page.getByRole("button", { name: "Поехать" });
  const stop = page.getByRole("button", { name: "Стоп", exact: true });
  const originalEta = await previewArrival(status);
  for (let i = 0; i < 2; i++) {
    const start = await time.getAttribute("datetime");
    if (!start) throw new Error("У часов нет начального времени");
    await depart.tap();
    await expect(time).not.toHaveAttribute("datetime", start);
    await stop.tap();
    await expect(status).toHaveText(/^Остановились/);
    await chooseStop(page, "lera");
    expect(await previewArrival(status)).not.toBe(originalEta);
    await chooseStop(page, "pavel");
    await expect(status).toHaveText(`Прибытие в ${originalEta}`);
  }
  await depart.tap();
  await page.getByRole("button", { name: "Пропустить поездку" }).tap();
  await expect(status).toHaveText("Прибыли · Павел Ильич");
  await expect(time).toHaveAttribute("datetime", originalEta);
});

test("щипок и смена ориентации сохраняют превью и игровое время", async ({
  page,
}) => {
  await page.goto("/");
  await chooseStop(page, "pavel");
  const canvas = page.locator("#game canvas");
  const eta = await previewArrival(page.getByRole("status"));
  const before = await canvas.screenshot();
  const touch = await page.context().newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { x: 153, y: 286, id: 1 },
      { x: 228, y: 286, id: 2 },
    ],
  });
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [
      { x: 103, y: 286, id: 1 },
      { x: 278, y: 286, id: 2 },
    ],
  });
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  expect((await canvas.screenshot()).equals(before)).toBe(false);

  await page.setViewportSize({ width: 915, height: 412 });
  await expect(canvas).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByRole("button", { name: "К машине" })).toBeInViewport();
  await expect(
    page.getByRole("heading", { name: "Павел Ильич" }),
  ).toBeVisible();
  await expect(page.locator("#city-time")).toHaveText("15:40");
  await expect(page.locator("#trip-minutes")).toHaveText(durationText);
  await expect(page.getByRole("status")).toHaveText(`Прибытие в ${eta}`);
});
