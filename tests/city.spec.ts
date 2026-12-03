import { expect, test } from "@playwright/test";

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
  const destination = page.getByLabel("Куда едем");
  await expect(canvas).toBeInViewport({ ratio: 0.99 });
  await expect(destination).toHaveValue("pavel");
  await expect(time).toHaveText("15:40");
  await expect(status).toHaveText("21 мин · Прибытие в 16:01");
  await page.getByRole("button", { name: "Приблизить" }).tap();
  await page.getByRole("button", { name: "К машине" }).tap();
  await expect(time).toHaveText("15:40");
  await expect(status).toHaveText("21 мин · Прибытие в 16:01");

  await page.getByRole("button", { name: "Поехать" }).tap();
  await expect(destination).toBeDisabled();
  await expect(time).toHaveText("15:40");
  await expect(status).toHaveText("Прибыли · Павел Ильич", { timeout: 20_000 });
  await expect(time).toHaveText("16:01");
  await expect(page.getByRole("button", { name: "Поехать" })).toBeDisabled();
  expect(errors).toEqual([]);
});

test("пропуск проезда применяет только одну поездку и оставляет машину у дома", async ({
  page,
}) => {
  await page.goto("/");
  const time = page.locator("#city-time");
  const destination = page.getByLabel("Куда едем");
  await page.getByRole("button", { name: "Поехать" }).tap();
  await page.getByRole("button", { name: "Пропустить поездку" }).tap();
  await expect(time).toHaveText("16:01");
  await expect(page.locator("#car-location")).toHaveText("Павел Ильич");
  await expect(
    page.getByRole("button", { name: "Пропустить поездку" }),
  ).toBeHidden();
  await destination.selectOption("warehouse");
  await expect(page.getByRole("status")).toHaveText(
    "21 мин · Прибытие в 16:22",
  );
  await expect(time).toHaveText("16:01");
});

test("уменьшенное движение завершает тот же проезд", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Поехать" }).click();
  await expect(page.getByRole("status")).toHaveText("Прибыли · Павел Ильич");
  await expect(page.locator("#city-time")).toHaveText("16:01");
  await expect(
    page.getByRole("button", { name: "Пропустить поездку" }),
  ).toBeHidden();
});

test("щипок и смена ориентации сохраняют превью и игровое время", async ({
  page,
}) => {
  await page.goto("/");
  const destination = page.getByLabel("Куда едем");
  const canvas = page.locator("#game canvas");
  await expect(destination).toHaveValue("pavel");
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
  await expect(destination).toHaveValue("pavel");
  await expect(page.locator("#city-time")).toHaveText("15:40");
  await expect(page.getByRole("status")).toHaveText(
    "21 мин · Прибытие в 16:01",
  );
});
