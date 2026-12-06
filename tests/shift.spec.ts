import {
  type CDPSession,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import type { StopId } from "../src/game/shift";
import { chooseStop, openDeliveryBrief, openDeparture } from "./city-controls";

const handOff = "Передать коробку";
const toMap = "На карту";

// Whole shifts include several animated trips through city traffic.
test.describe.configure({ timeout: 300_000 });

async function travel(
  page: Page,
  destination: StopId,
  { completed = false } = {},
) {
  await chooseStop(page, destination);
  const status = page.locator("#scene-status");
  if (completed) {
    await expect(page.locator("#route-completed")).toBeVisible();
    await expect(page.locator("#route-completed")).toHaveText("Выполнено");
  }
  const { button: depart, arrival: eta } = await openDeparture(
    page,
    destination,
  );
  if (completed) {
    await expect(page.locator("#delivery-brief-completed")).toBeVisible();
    await expect(page.locator("#delivery-brief-completed")).toHaveText(
      "Выполнено",
    );
  }
  await expect(status).toHaveText(`Прибытие в ${eta.slice(0, 5)}`);
  await depart.click();
  await expect(status).toHaveText(
    destination === "ruslan" ? "Подъезжаем · Руслан" : /^Прибыли ·/,
    { timeout: 60_000 },
  );
  await expect(page.locator("#city-time")).toHaveAttribute("datetime", eta);
}

async function stopAction(page: Page, name: RegExp) {
  await page.locator("#stop-commands").getByRole("button", { name }).click();
}

function encounter(page: Page) {
  return page.locator(".quest-preview[open]");
}

function choice(page: Page, name: string | RegExp) {
  return encounter(page).getByRole("button", {
    name,
    exact: typeof name === "string",
  });
}

async function openCompletion(page: Page, action = toMap) {
  await choice(page, action).click();
  const card = encounter(page).locator(".quest-completion");
  await expect(
    card.getByRole("heading", { name: "Задача выполнена" }),
  ).toBeVisible();
  return card;
}

async function completeVisit(page: Page, action = toMap) {
  await openCompletion(page, action);
  await choice(page, toMap).click();
  await expect(encounter(page)).toBeHidden();
}

async function currentTime(page: Page) {
  const value =
    (await page.locator("#city-time").getAttribute("datetime")) ?? "";
  expect(value).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  const [hour, minute, second] = value.split(":").map(Number);
  return (hour * 60 + minute) * 60 + second;
}

async function ringAtApartment(page: Page) {
  const arrived = await currentTime(page);
  await choice(page, /Подняться.*1 мин/).click();
  expect(await currentTime(page)).toBe(arrived + 60);
  await choice(page, /Позвонить.*1 мин/).click();
  expect(await currentTime(page)).toBe(arrived + 120);
}

async function handOffAtApartment(page: Page, name = handOff) {
  await ringAtApartment(page);
  const atDoor = await currentTime(page);
  await choice(page, name).click();
  expect(await currentTime(page)).toBe(atDoor);
}

async function handOffToPavel(page: Page) {
  await handOffAtApartment(page);
  const deliveredAt = await currentTime(page);
  await choice(page, "Спуститься").click();
  expect(await currentTime(page)).toBe(deliveredAt);
}

async function handOffToTamara(page: Page, stayForTea = false) {
  await handOffAtApartment(page);
  const deliveredAt = await currentTime(page);
  await expect(encounter(page)).toContainText(
    "Из комнаты: «Том, ты хоть узнала, человек обедал?»",
  );
  await expect(
    encounter(page).locator('img[src*="tamara-delivered"]'),
  ).toBeVisible();
  await choice(page, "Ну всё, мне пора").click();
  await expect(encounter(page)).toContainText("У него это вместо приветствия.");
  await expect(
    encounter(page).locator('img[src*="tamara-offer"]'),
  ).toBeVisible();
  expect(await currentTime(page)).toBe(deliveredAt);
  if (stayForTea) {
    await choice(page, /Остаться на чай.*10 мин/).click();
    await expect(encounter(page)).toContainText(
      "Отец: «Спасибо что посидел с нами, было приятно пообщаться».",
    );
    await expect(
      encounter(page).locator('img[src*="tamara-tea"]'),
    ).toBeVisible();
    expect(await currentTime(page)).toBe(deliveredAt + 600);
  } else {
    await choice(page, "Нет спасибо, нужно ехать").click();
    await expect(encounter(page)).toContainText("Хорошей дороги!");
    expect(await currentTime(page)).toBe(deliveredAt);
  }
  await completeVisit(page);
}

async function handOffToLera(page: Page, greet = false) {
  const arrived = await currentTime(page);
  await choice(page, /Написать сообщение.*1 мин/).click();
  expect(await currentTime(page)).toBe(arrived + 60);
  await expect(
    choice(page, "Громко поздороваться и передать коробку"),
  ).toBeVisible();
  await choice(
    page,
    greet
      ? "Громко поздороваться и передать коробку"
      : "Улыбнуться, кивнуть и передать коробку",
  ).click();
  await expect(encounter(page)).toContainText(
    greet ? "Лера подхватывает коробку, кивает и улыбается." : "кивает",
  );
  const deliveredArt = encounter(page).locator('img[src*="lera-delivered"]');
  await expect(deliveredArt).toBeVisible();
  await expect
    .poll(() =>
      deliveredArt.evaluate(
        (image) => (image as HTMLImageElement).naturalWidth,
      ),
    )
    .toBeGreaterThan(0);
  expect(await currentTime(page)).toBe(arrived + 60);
}

async function loadWarehouse(page: Page, count: number) {
  const dialog = page.locator("#warehouse-dialog");
  await expect(dialog).toBeVisible();
  for (let box = 0; box < count; box++) {
    await dialog.locator("#warehouse-load").click();
  }
  await expect(dialog.locator("#warehouse-cargo-count")).toHaveText("2 из 2");
  await dialog.locator("#close-warehouse").click();
}

async function dragBox(touch: CDPSession, from: Locator, to: Locator) {
  const source = await from.boundingBox();
  const target = await to.boundingBox();
  if (!source || !target) throw new Error("Ячейки склада должны быть видны");
  const center = ({ x, y, width, height }: typeof source) => ({
    x: x + width / 2,
    y: y + height / 2,
  });
  const start = center(source);
  const end = center(target);
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ ...start, id: 1 }],
  });
  for (const fraction of [0.25, 0.5, 0.75, 1]) {
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: start.x + (end.x - start.x) * fraction,
          y: start.y + (end.y - start.y) * fraction,
          id: 1,
        },
      ],
    });
  }
  await expect(from.page().locator(".warehouse-drag-ghost")).toBeVisible();
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

test("заказы, складская догрузка и частичный итог работают без лишнего расхода времени", async ({
  page,
}) => {
  await page.goto("/");
  const time = page.locator("#city-time");
  await expect(page.locator("#cargo-count")).toHaveText("2 из 2");
  await expect(page.getByText("Смена до 18:30", { exact: true })).toBeVisible();
  await expect(page.locator(".cargo-slot.is-filled")).toHaveCount(2);
  await expect(page.locator(".city-progress")).toContainText("Заказы");
  const warehouse = page.locator("#warehouse-dialog");
  const warehouseTitle = page.locator("#open-warehouse");
  await expect(warehouse).toBeHidden();
  await expect(page.locator("#stop-here")).toHaveText("Вы здесь");
  await chooseStop(page, "warehouse");
  await expect(warehouse).toBeVisible();
  const shelfSlots = warehouse.locator(
    '[data-warehouse-zone="warehouse"] [data-warehouse-slot]',
  );
  await expect(shelfSlots).toHaveCount(6);
  await expect(warehouse.locator("#warehouse-stock-count")).toHaveText(
    "2 из 6",
  );
  await expect(warehouse.locator("#warehouse-load")).toBeDisabled();
  await expect(warehouse.locator("#warehouse-unload")).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(warehouseTitle).toBeFocused();

  const toggle = page.getByRole("button", { name: "Куда едем?" });
  await toggle.press("Enter");
  const chooser = page.getByRole("dialog", { name: "Куда едем?" });
  await expect(chooser).toBeVisible();
  await expect(
    chooser.getByRole("button", { name: /Пятёрочка/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chooser).toBeHidden();
  await expect(toggle).toBeFocused();
  await toggle.press("Enter");
  const list = page.getByRole("region", { name: "Список заказов" });
  await expect(list.getByRole("button")).toHaveCount(5);
  await expect(
    list.getByRole("button", { name: /Павел Ильич.*ул\. Пушистиков, д\. 5/ }),
  ).toBeVisible();
  await list
    .getByRole("button", {
      name: /Оксана.*ул\. Тёплых Окон, д\. 12.*0 из 2.*17:00/,
    })
    .click();
  await expect(page.getByRole("heading", { name: "Оксана" })).toBeFocused();
  await expect(page.locator("#stop-preview")).toHaveText("Принимает с 17:00");
  const firstBrief = await openDeliveryBrief(page);
  await expect(firstBrief.locator("#delivery-brief-arrival")).toHaveText(
    "16:00",
  );
  await firstBrief.getByRole("button", { name: "Назад", exact: true }).click();
  const change = page.getByRole("button", {
    name: /Оксана Выбрать другой адрес/i,
  });
  await change.press("Enter");
  await expect(chooser).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chooser).toBeHidden();
  await expect(change).toBeFocused();
  await page.getByRole("button", { name: "Закрыть маршрут" }).press("Enter");
  await expect(time).toHaveText("15:40");
  await expect(page.getByRole("button", { name: "Поехать" })).toBeHidden();

  await travel(page, "pavel");
  await expect(encounter(page)).toBeVisible();
  const timeAtPavel = await currentTime(page);
  const canvas = page.locator("#game canvas");
  const captureMap = () =>
    canvas.screenshot({
      animations: "disabled",
      // Hide the illustration only in the screenshot so the map can be compared.
      style:
        ".quest-preview, .quest-preview::backdrop { visibility: hidden !important; }",
    });
  const firstMapFrame = await captureMap();
  await expect
    .poll(async () => (await captureMap()).equals(firstMapFrame))
    .toBe(false);
  await expect(encounter(page)).toBeVisible();
  expect(await currentTime(page)).toBe(timeAtPavel);
  await choice(page, "Вернуться на карту").click();
  await expect(encounter(page)).toBeHidden();
  await expect(page.locator("#cargo-count")).toHaveText("2 из 2");
  expect(await currentTime(page)).toBe(timeAtPavel);
  await chooseStop(page, "pavel");
  await (await openDeliveryBrief(page))
    .getByRole("button", { name: "Открыть встречу", exact: true })
    .click();
  await handOffToPavel(page);
  await expect(encounter(page).locator('img[src*="pavel-yard"]')).toBeVisible();
  const beforePurchase = await currentTime(page);
  await choice(page, /Сходить за вкусняшкой для котика.*5 мин/).click();
  await expect(encounter(page)).toContainText(
    "Вы оплачиваете покупку картой Апельсин с кешбеком в Пятерочке",
  );
  await expect(
    encounter(page).locator('img[src*="pavel-store"]'),
  ).toBeVisible();
  await choice(page, "Дальше").click();
  await expect(encounter(page)).toContainText(
    "Павел Ильич: «Ого, вот это спасибо! Слышал, Вась? Тебе».",
  );
  await expect(encounter(page).locator('img[src*="pavel-gift"]')).toBeVisible();
  expect(await currentTime(page)).toBe(beforePurchase + 300);
  const card = await openCompletion(page);
  await expect(
    card.getByRole("heading", { name: "Задача выполнена" }),
  ).toBeFocused();
  await expect(card.getByText("Павел Ильич", { exact: true })).toBeVisible();
  await expect(
    card.getByText("Оставшиеся задания", { exact: true }),
  ).toBeVisible();
  await expect(card.getByRole("listitem")).toHaveCount(4);
  await expect(
    card.getByRole("listitem").filter({ hasText: "Оксана" }),
  ).toHaveText("Оксана");
  await expect(card.locator(".quest-completion__bonus")).toHaveCount(0);
  await expect
    .poll(() =>
      card.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await choice(page, toMap).click();
  expect(await currentTime(page)).toBe(beforePurchase + 300);
  await expect(page.locator("#car-location")).toHaveText("Павел Ильич");
  await expect(page.locator("#cargo-count")).toHaveText("1 из 2");
  await expect(page.locator(".cargo-slot.is-filled")).toHaveCount(1);
  await expect(page.locator("#order-progress")).toHaveText("1/5");
  await chooseStop(page, "pavel");
  await expect(page.locator("#route-completed")).toBeVisible();
  await expect(page.locator("#route-completed")).toHaveText("Выполнено");
  const completedBrief = await openDeliveryBrief(page);
  await expect(
    completedBrief.locator("#delivery-brief-completed"),
  ).toBeVisible();
  await expect(completedBrief.locator("#delivery-brief-completed")).toHaveText(
    "Выполнено",
  );
  await completedBrief
    .getByRole("button", { name: toMap, exact: true })
    .click();
  await expect(completedBrief).toBeHidden();
  expect(await currentTime(page)).toBe(beforePurchase + 300);
  await travel(page, "warehouse");
  await expect(warehouse).toBeVisible();
  const filledShelfSlot = warehouse
    .locator(
      '[data-warehouse-zone="warehouse"] [data-warehouse-slot].is-filled',
    )
    .first();
  const trunk = warehouse.locator('[data-warehouse-zone="cargo"]');
  const filledTrunkSlot = trunk.locator("[data-warehouse-slot].is-filled");
  const emptyTrunkSlot = trunk.locator("[data-warehouse-slot]:not(.is-filled)");
  const arrivalTime = (await time.getAttribute("datetime")) ?? "";
  const afterTransfer = new Date(`2000-01-01T${arrivalTime}Z`);
  afterTransfer.setUTCMinutes(afterTransfer.getUTCMinutes() + 4);
  const stockTime = afterTransfer.toISOString().slice(11, 19);

  const touch = await page.context().newCDPSession(page);
  await dragBox(touch, filledShelfSlot, filledTrunkSlot);
  await expect(time).toHaveAttribute("datetime", arrivalTime);
  await expect(warehouse.locator("#warehouse-stock-count")).toHaveText(
    "2 из 6",
  );
  await dragBox(touch, filledShelfSlot, emptyTrunkSlot);
  await expect(time).toHaveAttribute("datetime", stockTime);
  await touch.detach();
  await expect(warehouse.locator("#warehouse-stock-count")).toHaveText(
    "1 из 6",
  );
  await expect(page.locator("#cargo-count")).toHaveText("2 из 2");
  await expect(warehouse.locator("#warehouse-load")).toBeDisabled();
  await warehouse.locator("#warehouse-unload").press("Enter");
  await expect(page.locator("#cargo-count")).toHaveText("1 из 2");
  await warehouse.locator("#close-warehouse").click();
  await expect(warehouse).toBeHidden();
  await expect(page.locator("#stop-details")).toBeHidden();
  await expect(warehouseTitle).toBeVisible();
  await warehouseTitle.click();
  await loadWarehouse(page, 1);
  await expect(time).toHaveAttribute("datetime", stockTime);

  await travel(page, "pavel", { completed: true });
  await expect(encounter(page)).toContainText("Заказ выполнен");
  await choice(page, toMap).click();
  const finishTime = await time.getAttribute("datetime");
  await expect(page.locator("#cargo-count")).toHaveText("2 из 2");
  await expect(page.locator("#order-progress")).toHaveText("1/5");

  const finish = page.getByRole("button", { name: "Завершить смену" });
  const dialog = page.getByRole("dialog", { name: "Завершить смену?" });
  await expect(finish).toBeHidden();
  await page.locator("#shift-menu summary").click();
  await finish.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(await time.getAttribute("datetime")).toBe(finishTime);
  await finish.click();
  await dialog.getByRole("button", { name: "Завершить", exact: true }).click();
  await expect(page.locator("#result-summary")).toContainText(
    "Заказы 1/5 · Коробки 1/6",
  );
  await expect(page.locator("#result-orders")).toContainText(
    "Павел Ильич · 1 из 1 · Доставлено",
  );
  await expect(page.getByRole("button", { name: "Поехать" })).toBeHidden();
  await page.getByRole("button", { name: "Повторить смену" }).click();
  await expect(page.locator("#car-location")).toHaveText("Склад X5");
  await expect(time).toHaveText("15:40");
  await expect(page.locator("#box-progress")).toHaveText("0/6");
});

test("две передачи Оксане за разные визиты закрывают смену", async ({
  page,
}) => {
  await page.goto("/");
  await travel(page, "ruslan");
  // The 17 min 39 s route from the warehouse opens the scene at 80%.
  await expect(page.locator("#city-time")).toHaveAttribute(
    "datetime",
    "15:54:07",
  );
  const approach = await currentTime(page);
  await choice(page, toMap).click();
  await expect(encounter(page)).toBeHidden();
  expect(await currentTime(page)).toBe(approach);
  await chooseStop(page, "ruslan");
  await (await openDeliveryBrief(page))
    .getByRole("button", { name: "Открыть встречу", exact: true })
    .click();
  await expect(encounter(page)).toContainText("дорогу укладывают");
  await choice(page, /Подъехать с другого входа.*2 мин/).click();
  expect(await currentTime(page)).toBe(approach + 2 * 60);
  await choice(page, handOff).click();
  expect(await currentTime(page)).toBe(approach + 2 * 60);
  await choice(page, toMap).click();
  await expect(encounter(page)).toContainText("У выезда всё встало");
  await choice(page, "Дальше").click();
  await expect(encounter(page)).toContainText("Потеряно 7 минут");
  expect(await currentTime(page)).toBe(approach + 9 * 60);
  await completeVisit(page);
  await expect(page.locator("#car-location")).toHaveText("Руслан");
  await travel(page, "pavel");
  await handOffToPavel(page);
  await completeVisit(page, "Закончить");
  await travel(page, "warehouse");
  await loadWarehouse(page, 2);
  await travel(page, "tamara");
  await handOffToTamara(page);
  await travel(page, "oksana");
  await handOffAtApartment(page);
  await choice(page, toMap).click();
  await expect(encounter(page)).toBeHidden();
  await expect(page.locator("#cargo-count")).toHaveText("0 из 2");
  await expect(page.locator(".cargo-slot.is-filled")).toHaveCount(0);
  await expect(page.locator("#order-progress")).toHaveText("3/5");
  await expect(page.locator("#box-progress")).toHaveText("4/6");
  await page.getByRole("button", { name: "Куда едем?" }).click();
  await expect(
    page.getByRole("button", { name: /Оксана.*1 из 2/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Закрыть список" }).click();
  await chooseStop(page, "oksana");
  await (await openDeliveryBrief(page))
    .getByRole("button", { name: "Открыть встречу", exact: true })
    .click();
  await expect(encounter(page)).toContainText(
    "Вторая коробка — в следующий визит",
  );
  await expect(choice(page, handOff)).toHaveCount(0);
  await choice(page, toMap).click();
  await travel(page, "store");
  await stopAction(page, /^Получить две коробки/);
  await expect(page.locator("#cargo-count")).toHaveText("2 из 2");
  await expect(
    page.getByRole("button", { name: /^Получить две коробки/ }),
  ).toBeDisabled();
  await travel(page, "lera");
  await handOffToLera(page, true);
  const remainingCard = await openCompletion(page);
  await expect(remainingCard.getByRole("listitem")).toHaveCount(1);
  await expect(
    remainingCard.getByRole("listitem").filter({ hasText: "Оксана" }),
  ).toHaveText("Оксана");
  await choice(page, toMap).click();
  await travel(page, "oksana");
  await handOffAtApartment(page);
  await expect(encounter(page)).toContainText("Спасибо вам! Счастливо!");
  await expect(page.locator("#result-summary")).toBeHidden();
  const card = await openCompletion(page, "К итогам");
  await expect(
    card.getByText("Все задания выполнены", { exact: true }),
  ).toBeVisible();
  await expect(card.locator(".quest-completion__bonus")).toHaveCount(0);
  await expect(page.locator("#result-summary")).toBeHidden();
  await choice(page, "К итогам смены").click();
  await expect(
    page.getByRole("heading", { name: "Все заказы доставлены" }),
  ).toBeVisible();
  await expect(page.locator("#result-summary")).toHaveText(
    "Заказы 5/5 · Коробки 6/6",
  );
  expect(await currentTime(page)).toBeLessThan(18 * 3600 + 30 * 60);
});

test("пешая встреча с Русланом и первая доставка двух коробок Оксане после 17:00 дают полный итог с бонусом", async ({
  page,
}) => {
  await page.goto("/");
  await travel(page, "tamara");
  await handOffToTamara(page, true);
  await travel(page, "pavel");
  await handOffToPavel(page);
  await completeVisit(page, "Закончить");
  await travel(page, "warehouse");
  await loadWarehouse(page, 2);
  await travel(page, "ruslan");
  const approach = await currentTime(page);
  await choice(page, /Припарковаться и донести.*5 мин/).click();
  await choice(page, handOff).click();
  await completeVisit(page);
  await expect(page.locator("#car-location")).toHaveText("Руслан");
  expect(await currentTime(page)).toBe(approach + 5 * 60);
  await travel(page, "lera");
  await handOffToLera(page);
  await completeVisit(page);
  await travel(page, "store");
  await stopAction(page, /^Получить две коробки/);
  await travel(page, "oksana");
  expect(await currentTime(page)).toBeGreaterThanOrEqual(17 * 3600);
  await handOffAtApartment(page, "Передать обе коробки");
  await expect(encounter(page)).toContainText("Хорошей дороги!");
  await expect(page.locator("#result-summary")).toBeHidden();
  const card = await openCompletion(page, "К итогам");
  await expect(
    card.getByText("Все задания выполнены", { exact: true }),
  ).toBeVisible();
  const bonus = card.locator(".quest-completion__bonus");
  await expect(
    bonus.getByText("Бонус за своевременную доставку", { exact: true }),
  ).toBeVisible();
  await expect(bonus.getByText("+1", { exact: true })).toBeVisible();
  await expect(page.locator("#result-summary")).toBeHidden();
  await choice(page, "К итогам смены").click();
  await expect(page.locator("#result-summary")).toContainText(
    "Заказы 5/5 · Коробки 6/6",
  );
  await expect(page.locator("#result-summary")).toContainText(
    "+1 · Оксана: обе коробки с первого визита с 17:00",
  );
});
