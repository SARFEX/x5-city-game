import { devices, expect, type Locator, test } from "@playwright/test";
import {
  chooseStop,
  openDeliveryBrief,
  openDeparture,
  previewArrival,
} from "./city-controls";

const durationText = /^(?:меньше )?\d+ мин$/;
const arrivalTimeout = 40_000;

function readDriveProgress(progress: Locator): Promise<number> {
  return progress.evaluate((element) => (element as HTMLProgressElement).value);
}

test("карточки пяти получателей показывают адрес и расчёт маршрута без расхода времени", async ({
  page,
}) => {
  test.slow();
  const deliveries = [
    ["tamara", "Тамара", "ул. Липовая, д. 14", "15:52", "13 мин"],
    ["pavel", "Павел Ильич", "ул. Пушистиков, д. 5", "15:59", "20 мин"],
    ["lera", "Лера", "ул. Левитана, д. 8", "15:56", "16 мин"],
    ["ruslan", "Руслан", "Кирпичный пер., д. 9", "15:54", "14 мин"],
    ["oksana", "Оксана", "ул. Тёплых Окон, д. 12", "16:00", "20 мин"],
  ] as const;
  await page.goto("/");
  const time = page.locator("#city-time");
  await expect(time).toBeVisible({ timeout: 25_000 });
  await page.touchscreen.tap(366, 261); // Tamara's pin at the starting camera.
  const viewDelivery = page.getByRole("button", { name: "Посмотреть" });

  for (const [id, name, address, eta, duration] of deliveries) {
    if (id !== "tamara") await chooseStop(page, id);
    await expect(page.getByRole("heading", { name })).toBeVisible();
    const avatar = page.locator("#route-avatar");
    await expect(avatar).toBeVisible();
    await expect(avatar).toHaveAttribute(
      "src",
      new RegExp(`/${id}(?:-[^/]+)?\\.png$`),
    );
    await expect(page.getByRole("button", { name: "Поехать" })).toBeHidden();
    const brief = await openDeliveryBrief(page);
    await expect(brief.getByRole("heading", { name })).toBeVisible();
    await expect(brief.getByText(address, { exact: true })).toBeVisible();
    await expect(brief.locator("#delivery-brief-avatar")).toHaveAttribute(
      "src",
      (await avatar.getAttribute("src")) ?? "",
    );
    await expect(brief.locator("#delivery-brief-hours")).toHaveText(
      id === "oksana" ? "С 17:00" : "Всю смену",
    );
    await expect(brief.locator("#delivery-brief-arrival-label")).toHaveText(
      id === "ruslan" ? "У въезда" : "Прибытие",
    );
    await expect(brief.locator("#delivery-brief-duration")).toHaveText(
      duration,
    );
    await expect(brief.locator("#delivery-brief-arrival")).toHaveText(eta);
    await expect(brief.locator("#delivery-brief-confirm")).toBeEnabled();
    await brief.getByRole("button", { name: "Назад", exact: true }).click();
    await expect(brief).toBeHidden();
    await expect(viewDelivery).toBeFocused();
    await expect(time).toHaveText("15:40");
  }
});

test("превью и полная поездка используют одно время прибытия", async ({
  page,
}) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto("/");
  const canvas = page.locator("#game canvas");
  const status = page.locator("#scene-status");
  const time = page.locator("#city-time");
  const chooser = page.getByRole("button", { name: "Куда едем?" });
  const progress = page.getByRole("progressbar", { name: "Прогресс поездки" });
  await expect(canvas).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByRole("button", { name: "Поехать" })).toBeHidden();
  await expect(progress).toBeHidden();
  await chooseStop(page, "pavel");
  await expect(
    page.getByRole("heading", { name: "Павел Ильич" }),
  ).toBeVisible();
  await expect(time).toHaveText("15:40");
  await expect(page.locator("#trip-minutes")).toHaveText(durationText);
  const eta = await previewArrival(page, "pavel");
  const zoomIn = page.getByRole("button", { name: "Приблизить" });
  await expect(zoomIn).toBeHidden();
  await page.locator("#shift-menu summary").press("Enter");
  await zoomIn.press("Enter");
  await zoomIn.press("Escape");
  await expect(zoomIn).toBeHidden();
  await page.getByRole("button", { name: "К машине" }).tap();
  await expect(time).toHaveText("15:40");
  expect(await previewArrival(page, "pavel")).toBe(eta);

  const { button: depart, arrival } = await openDeparture(page, "pavel");
  expect(arrival).toBe(eta);
  await depart.tap();
  await expect(status).toHaveText(`Прибытие в ${eta.slice(0, 5)}`);
  await expect(chooser).toBeHidden();
  await expect(progress).toBeVisible();
  const initialProgress = await readDriveProgress(progress);
  await expect
    .poll(() => readDriveProgress(progress))
    .toBeGreaterThan(initialProgress);
  expect(await readDriveProgress(progress)).toBeLessThan(1);
  await expect(page.locator("#drive-percent")).toHaveText(/^\d{1,2}%$/);
  await expect(page.locator("#skip-drive")).toHaveCount(0);
  await expect(time).not.toHaveText("15:40");
  await expect(time).not.toHaveAttribute("datetime", eta);
  await expect(status).toHaveText("Прибыли · Павел Ильич", {
    timeout: arrivalTimeout,
  });
  await expect(time).toHaveAttribute("datetime", eta);
  await expect(progress).toBeHidden();
  await expect(page.getByRole("button", { name: "Поехать" })).toBeHidden();
  expect(errors).toEqual([]);
});

test("после фоновой паузы поездка завершается один раз", async ({ page }) => {
  test.slow();
  await page.goto("/");
  await chooseStop(page, "pavel");
  const time = page.locator("#city-time");
  const status = page.locator("#scene-status");
  const { button: depart, arrival: eta } = await openDeparture(page, "pavel");
  const duration = (await page.locator("#trip-minutes").textContent()) ?? "";
  expect(duration).toMatch(durationText);
  await depart.tap();
  await depart.dispatchEvent("click");
  const lifecycle = await page.context().newCDPSession(page);
  await lifecycle.send("Page.setWebLifecycleState", { state: "frozen" });
  await lifecycle.send("Page.setWebLifecycleState", { state: "active" });
  await expect(status).toHaveText("Прибыли · Павел Ильич", {
    timeout: arrivalTimeout,
  });
  await expect(time).toHaveAttribute("datetime", eta);
  await expect(page.locator("#car-location")).toHaveText("Павел Ильич");
  await expect(page.locator("#drive-progress")).toBeHidden();
  const encounter = page.locator(".quest-preview[open]");
  await encounter.getByRole("button", { name: /Подняться.*1 мин/ }).click();
  await encounter.getByRole("button", { name: /Позвонить.*1 мин/ }).click();
  await encounter.getByRole("button", { name: "Передать коробку" }).click();
  await encounter.getByRole("button", { name: "Спуститься" }).click();
  await encounter.getByRole("button", { name: "Закончить" }).click();
  await expect(
    encounter.getByRole("heading", { name: "Задача выполнена" }),
  ).toBeVisible();
  await encounter
    .getByRole("button", { name: "На карту", exact: true })
    .click();
  const afterDelivery = (await time.getAttribute("datetime")) ?? "";
  await chooseStop(page, "warehouse");
  await expect(page.locator("#trip-minutes")).toHaveText(duration);
  const returnEta = await previewArrival(page, "warehouse");
  expect(returnEta > eta).toBe(true);
  await expect(time).toHaveAttribute("datetime", afterDelivery);
});

test.describe("iPhone с уменьшенным движением", () => {
  const { viewport, userAgent, isMobile, hasTouch } = devices["iPhone 13"];
  test.use({
    viewport,
    userAgent,
    isMobile,
    hasTouch,
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });

  test("трафик едет, а фургон проходит маршрут с прогрессом", async ({
    page,
  }) => {
    test.slow();
    await page.goto("/");
    const time = page.locator("#city-time");
    const status = page.locator("#scene-status");
    await expect(time).toHaveText("15:40");
    const canvas = page.locator("#game canvas");
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((ready) => {
        requestAnimationFrame(() => requestAnimationFrame(() => ready()));
      });
    });
    // At the warehouse the van and camera are idle. Only traffic changes the map.
    const parked = await canvas.screenshot({ animations: "disabled" });
    await expect
      .poll(async () =>
        (await canvas.screenshot({ animations: "disabled" })).equals(parked),
      )
      .toBe(false);
    await expect(time).toHaveText("15:40");

    await chooseStop(page, "store");
    const eta = await previewArrival(page, "store");
    const progress = page.locator("#drive-progress");
    const depart = page.getByRole("button", { name: "Поехать" });
    const stop = page.getByRole("button", { name: "Стоп", exact: true });
    await depart.tap();
    await expect(progress).toBeVisible();
    await expect.poll(() => readDriveProgress(progress)).toBeGreaterThan(0);
    await stop.tap();
    await expect(status).toHaveText(/^Остановились ·/);
    await expect(time).not.toHaveAttribute("datetime", eta);
    await chooseStop(page, "store");
    expect(await previewArrival(page, "store")).toBe(eta);
    await depart.tap();
    await expect(status).toHaveText("Прибыли · Пятёрочка", {
      timeout: arrivalTimeout,
    });
    await expect(time).toHaveAttribute("datetime", eta);
    await expect(progress).toBeHidden();
  });
});

test("Стоп фиксирует частичное время и позволяет поехать с дороги к другой цели", async ({
  page,
}) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  await chooseStop(page, "pavel");
  const time = page.locator("#city-time");
  const status = page.locator("#scene-status");
  const { button: depart } = await openDeparture(page, "pavel");
  const stop = page.getByRole("button", { name: "Стоп", exact: true });
  const progress = page.locator("#drive-progress");
  await depart.tap();
  await expect(time).toHaveText(/^15:4[4-9]$/, { timeout: 10_000 });
  // Dispatch both commands in one browser task so the brake cannot finish between clicks.
  await stop.evaluate((button) => {
    if (!(button instanceof HTMLButtonElement))
      throw new Error("Кнопка «Стоп» недоступна");
    button.click();
    button.click();
  });
  await expect(status).toHaveText(/^Остановились · В пути \d+ мин/);
  await expect(page.locator("#car-location")).toHaveText("На дороге");
  await expect(time).toHaveText(/^15:[45]\d$/);
  await expect(page.getByRole("button", { name: "Куда едем?" })).toBeFocused();
  await expect(page.locator("#trip-duration")).toBeHidden();
  await expect(stop).toBeHidden();
  await expect(progress).toBeHidden();

  const stoppedAt = await time.getAttribute("datetime");
  await chooseStop(page, "warehouse");
  await expect(page.locator("#trip-minutes")).toHaveText(durationText);
  const { button: returnToWarehouse, arrival: eta } = await openDeparture(
    page,
    "warehouse",
  );
  await page.getByRole("button", { name: "К машине" }).tap();
  expect(await time.getAttribute("datetime")).toBe(stoppedAt);
  await returnToWarehouse.tap();
  await expect(status).toHaveText("Прибыли · Склад X5", {
    timeout: arrivalTimeout,
  });
  await expect(page.locator("#warehouse-dialog")).toBeVisible();
  await expect(time).toHaveAttribute("datetime", eta);
  expect(errors).toEqual([]);
});

test("повторные остановки и осмотр другого маршрута сохраняют исходное ETA", async ({
  page,
}) => {
  test.slow();
  await page.goto("/");
  await chooseStop(page, "pavel");
  const status = page.locator("#scene-status");
  const time = page.locator("#city-time");
  const stop = page.getByRole("button", { name: "Стоп", exact: true });
  const progress = page.locator("#drive-progress");
  const originalEta = await previewArrival(page, "pavel");
  let progressBeforeStop = 0;
  for (let i = 0; i < 2; i++) {
    const start = await time.getAttribute("datetime");
    if (!start) throw new Error("У часов нет начального времени");
    const { button: depart, arrival } = await openDeparture(page, "pavel");
    expect(arrival).toBe(originalEta);
    const departureProgress = await depart.evaluate((button) => {
      (button as HTMLButtonElement).click();
      return document.querySelector<HTMLProgressElement>("#drive-progress")
        ?.value;
    });
    expect(departureProgress).toBeGreaterThanOrEqual(progressBeforeStop);
    await expect(time).not.toHaveAttribute("datetime", start);
    progressBeforeStop = await readDriveProgress(progress);
    expect(progressBeforeStop).toBeGreaterThan(0);
    await stop.tap();
    await expect(status).toHaveText(/^Остановились/);
    await expect(progress).toBeHidden();
    await chooseStop(page, "lera");
    expect(await previewArrival(page, "lera")).not.toBe(originalEta);
    await chooseStop(page, "pavel");
    expect(await previewArrival(page, "pavel")).toBe(originalEta);
  }
  const { button: depart } = await openDeparture(page, "pavel");
  await depart.tap();
  await expect(status).toHaveText("Прибыли · Павел Ильич", {
    timeout: arrivalTimeout,
  });
  await expect(time).toHaveAttribute("datetime", originalEta);
});

test("щипок и смена ориентации сохраняют превью и игровое время", async ({
  page,
}) => {
  await page.goto("/");
  await chooseStop(page, "pavel");
  const canvas = page.locator("#game canvas");
  const eta = await previewArrival(page, "pavel");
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
  expect(await previewArrival(page, "pavel")).toBe(eta);
});

test("повторное нажатие прицела плавно возвращает начальный масштаб при уменьшенном движении", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await page.goto("/");
  const time = page.locator("#city-time");
  await expect(time).toHaveText("15:40");
  const tamara = page.getByRole("heading", { name: "Тамара" });
  const closeRoute = page.getByRole("button", { name: "Закрыть маршрут" });
  const locateCar = page.getByRole("button", { name: "К машине" });
  const menu = page.locator("#shift-menu summary");
  await expect(locateCar).toBeVisible();
  await page.clock.runFor(64);

  const tapTamara = async (x: number, y: number) => {
    await page.touchscreen.tap(x, y);
    await expect(tamara).toBeVisible();
  };

  // The two zoom levels place the same pin farther apart than its tap area.
  await tapTamara(366, 261);
  await closeRoute.tap();
  await menu.tap();
  for (let i = 0; i < 2; i++) await page.locator("#zoom-out").tap();
  await menu.tap();

  // Let the first aim command recover the view at the chosen zoom level.
  await locateCar.tap();
  await page.clock.runFor(750);
  await tapTamara(308, 318);
  await closeRoute.tap();

  // The pin must be hittable between its two resting positions mid-transition.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await locateCar.evaluate((button: HTMLButtonElement) => button.click());
  await page.clock.runFor(80);
  await tapTamara(335, 291);
  await page.clock.runFor(750);
  await page.clock.resume();
  await closeRoute.tap();
  await tapTamara(366, 261);
  await expect(time).toHaveText("15:40");
});

test.describe("Окно игры на десктопе", () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
  });

  test("карта занимает не больше двух третей высоты по ширине", async ({
    page,
  }) => {
    await page.goto("/");
    const canvas = page.locator("#game canvas");
    const dimensions = () =>
      canvas.evaluate((element: HTMLCanvasElement) => {
        const { x, width, height } = element.getBoundingClientRect();
        return [x, width, height, element.width, element.height];
      });
    await expect.poll(dimensions).toEqual([420, 600, 900, 600, 900]);
    const mapHit = (x: number) =>
      page.evaluate(
        (point) =>
          Boolean(document.elementFromPoint(point, 450)?.closest("#game")),
        x,
      );
    expect(await mapHit(10)).toBe(false);
    expect(await mapHit(720)).toBe(true);
    expect(await mapHit(1430)).toBe(false);

    await page.setViewportSize({ width: 950, height: 540 });
    await expect.poll(dimensions).toEqual([295, 360, 540, 360, 540]);
    await page.getByRole("button", { name: "Куда едем?" }).click();
    const orders = page.getByRole("dialog", { name: "Куда едем?" });
    await expect(orders).toBeVisible();
    expect(
      await orders.evaluate((element) => {
        const { left, right } = element.getBoundingClientRect();
        return left >= 295 && right <= 655;
      }),
    ).toBe(true);
    await orders.getByRole("button", { name: /^Склад X5 / }).click();
    const warehouse = page.locator("#warehouse-dialog");
    await expect(warehouse).toBeVisible();
    expect(
      await warehouse.evaluate((element) => {
        const { left, right } = element.getBoundingClientRect();
        return left >= 295 && right <= 655;
      }),
    ).toBe(true);
    await warehouse.locator("#close-warehouse").click();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(dimensions).toEqual([0, 390, 844, 390, 844]);
    await expect(page.locator("#city-time")).toHaveText("15:40");
  });
});

test.describe("Экран телефона с DPR 3", () => {
  test.use({
    viewport: { width: 412, height: 764 },
    deviceScaleFactor: 3,
    reducedMotion: "reduce",
  });

  test("чёткая карта сохраняет область нажатия после отдаления", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/");
    const canvas = page.locator("#game canvas");
    await expect(page.locator("#city-time")).toHaveText("15:40");
    const size = () =>
      canvas.evaluate((element) => {
        const { clientWidth, clientHeight, width, height } =
          element as HTMLCanvasElement;
        return [clientWidth, clientHeight, width, height];
      });
    await expect.poll(size).toEqual([412, 764, 1236, 2292]);

    const menu = page.locator("#shift-menu summary");
    await menu.tap();
    for (let i = 0; i < 3; i++) await page.locator("#zoom-out").tap();
    await menu.tap();

    // At minimum zoom the store pin is near (335, 419). Tap beyond its ink.
    await page.touchscreen.tap(355, 419);
    await expect(
      page.getByRole("heading", { name: "Пятёрочка" }),
    ).toBeVisible();

    await page.setViewportSize({ width: 764, height: 412 });
    await expect.poll(size).toEqual([764, 412, 2292, 1236]);
    await expect(canvas).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator("#city-time")).toHaveText("15:40");
  });
});
