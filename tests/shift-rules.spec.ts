import { expect, test } from "@playwright/test";
import {
  type ActionId,
  applyStopAction,
  arrive,
  canTravel,
  createShift,
  finishShift,
  getStopActions,
  leaveStop,
  orders,
  progress,
  type Shift,
  type StopId,
  shiftEnd,
  shiftStart,
  stopOnRoad,
  transferWarehouseBox,
  warehouseCapacity,
  warehouseTransferOptions,
} from "../src/game/shift";

const oksanaOpens = 17 * 60;
const storeTimes = { walk: 8, drive: 4 };

function visit(shift: Shift, destination: StopId, minute = shift.minute + 1) {
  return arrive(
    leaveStop(shift, destination, minute - shift.minute),
    destination,
    minute,
  );
}

function action(shift: Shift, id: ActionId) {
  return getStopActions(shift).actions.find((option) => option.id === id);
}

function visitRuslan(cargo = 1) {
  let shift = createShift();
  if (cargo === 1)
    shift = applyStopAction(visit(shift, "pavel"), "deliver-one");
  return visit(shift, "ruslan");
}

test("заказы и все запасы известны на старте смены", () => {
  const shift = createShift();
  expect(shift).toMatchObject({
    at: "warehouse",
    minute: shiftStart,
    cargo: 2,
    warehouse: 2,
    store: 2,
  });
  expect(orders).toHaveLength(5);
  expect(orders.find(({ id }) => id === "oksana")).toMatchObject({
    boxes: 2,
    opensAt: oksanaOpens,
  });
  expect(progress(shift)).toEqual({ addresses: 0, boxes: 0 });
  expect(getStopActions(shift).actions).toEqual([]);
  expect(warehouseTransferOptions(shift, "load").disabledReason).toBe(
    "Багажник заполнен.",
  );
  expect(
    warehouseTransferOptions(shift, "unload").disabledReason,
  ).toBeUndefined();
  expect(transferWarehouseBox(shift, "load")).toBe(shift);
});

test("склад вмещает все шесть коробок при двух коробках на старте", () => {
  const shift = createShift();
  const unloaded = transferWarehouseBox(
    transferWarehouseBox(shift, "unload"),
    "unload",
  );
  expect(unloaded).toMatchObject({
    cargo: 0,
    warehouse: 4,
    minute: shift.minute + 4,
  });

  const collectedStoreStock = applyStopAction(visit(unloaded, "store"), "load");
  const returned = visit(collectedStoreStock, "warehouse");
  const filled = transferWarehouseBox(
    transferWarehouseBox(returned, "unload"),
    "unload",
  );
  expect(warehouseCapacity).toBe(6);
  expect(filled).toMatchObject({
    cargo: 0,
    warehouse: warehouseCapacity,
    store: 0,
    minute: returned.minute + 4,
  });
  expect(transferWarehouseBox(filled, "unload")).toBe(filled);
});

test("склад перемещает по одной коробке в любую сторону, учитывая заполнение и время визита", () => {
  let shift = applyStopAction(visit(createShift(), "pavel"), "deliver-one");
  shift = visit(shift, "warehouse");
  const loadedOne = transferWarehouseBox(shift, "load");
  expect(loadedOne).toMatchObject({
    cargo: 2,
    warehouse: 1,
    minute: shift.minute + 4,
  });
  expect(transferWarehouseBox(loadedOne, "load")).toBe(loadedOne);
  const returned = transferWarehouseBox(loadedOne, "unload");
  expect(returned).toMatchObject({
    cargo: 1,
    warehouse: 2,
    minute: loadedOne.minute,
  });
  expect(transferWarehouseBox(returned, "unload")).toMatchObject({
    cargo: 0,
    warehouse: 3,
    minute: loadedOne.minute,
  });
  expect(transferWarehouseBox(returned, "load")).toEqual(loadedOne);

  shift = applyStopAction(visit(loadedOne, "tamara"), "deliver-one");
  shift = applyStopAction(visit(shift, "lera"), "deliver-one");
  expect(transferWarehouseBox(shift, "unload")).toBe(shift);
  const backAtWarehouse = visit(shift, "warehouse");
  expect(
    warehouseTransferOptions(backAtWarehouse, "unload").disabledReason,
  ).toBe("В багажнике нет коробок.");
  shift = transferWarehouseBox(backAtWarehouse, "load");
  expect(shift).toMatchObject({
    cargo: 1,
    warehouse: 0,
    minute: backAtWarehouse.minute + 4,
  });
  expect(warehouseTransferOptions(shift, "load").disabledReason).toBe(
    "На складе нет коробок.",
  );
  expect(transferWarehouseBox(shift, "load")).toBe(shift);
});

test("две коробки на складе занимают четыре минуты за визит, даже если первую выгрузили", () => {
  let shift = applyStopAction(visit(createShift(), "pavel"), "deliver-one");
  shift = applyStopAction(visit(shift, "tamara"), "deliver-one");
  const atWarehouse = visit(shift, "warehouse");
  const loadOne = transferWarehouseBox(atWarehouse, "load");
  expect(loadOne).toMatchObject({
    cargo: 1,
    warehouse: 1,
    minute: atWarehouse.minute + 4,
  });
  const loadBoth = transferWarehouseBox(loadOne, "load");
  expect(loadBoth).toMatchObject({
    cargo: 2,
    warehouse: 0,
    minute: loadOne.minute,
  });

  const nextVisit = visit(visit(loadBoth, "store"), "warehouse");
  expect(warehouseTransferOptions(nextVisit, "unload").minutes).toBe(4);
  const unloadOne = transferWarehouseBox(nextVisit, "unload");
  expect(unloadOne).toMatchObject({
    cargo: 1,
    warehouse: 1,
    minute: nextVisit.minute + 4,
  });
  expect(transferWarehouseBox(unloadOne, "load")).toMatchObject({
    cargo: 2,
    warehouse: 0,
    minute: unloadOne.minute,
  });
  expect(progress(unloadOne)).toEqual(progress(shift));
  expect(unloadOne.store).toBe(shift.store);
});

test("перенос коробки доступен только на складе и до окончания смены", () => {
  const delivered = applyStopAction(
    visit(createShift(), "pavel"),
    "deliver-one",
  );
  const driving = leaveStop(delivered, "warehouse");
  expect(transferWarehouseBox(driving, "load")).toBe(driving);

  const tooLate = visit(delivered, "warehouse", shiftEnd - 3.99);
  expect(warehouseTransferOptions(tooLate, "load").disabledReason).toMatch(
    /после конца смены/,
  );
  expect(transferWarehouseBox(tooLate, "load")).toBe(tooLate);

  const justFits = visit(delivered, "warehouse", shiftEnd - 4);
  const ended = transferWarehouseBox(justFits, "load");
  expect(ended).toMatchObject({
    cargo: 2,
    warehouse: 1,
    minute: shiftEnd,
    endReason: "time",
  });
  expect(transferWarehouseBox(ended, "unload")).toBe(ended);
});

test("магазин отдаёт всю пару один раз и только в пустой кузов", () => {
  let shift = visit(
    applyStopAction(visit(createShift(), "pavel"), "deliver-one"),
    "store",
  );
  expect(action(shift, "load")?.disabledReason).toBe(
    "Для двух коробок нужен пустой кузов.",
  );
  expect(applyStopAction(shift, "load")).toBe(shift);

  shift = applyStopAction(visit(shift, "lera"), "deliver-one");
  shift = visit(shift, "store");
  const loaded = applyStopAction(shift, "load");
  expect(loaded).toMatchObject({
    cargo: 2,
    store: 0,
    minute: shift.minute + 4,
  });
  shift = applyStopAction(visit(loaded, "tamara"), "deliver-one");
  shift = visit(shift, "store");
  expect(action(shift, "load")?.disabledReason).toBe(
    "Партия из двух коробок уже получена.",
  );
  expect(applyStopAction(shift, "load")).toBe(shift);
});

test("ранний визит к Оксане позволяет уехать без передачи или дождаться окна", () => {
  const early = visit(createShift(), "oksana", oksanaOpens - 0.75);
  expect(getStopActions(early)).toMatchObject({
    message: "Оксана принимает с 17:00.",
    actions: [{ id: "wait", minutes: 0.75 }],
  });
  expect(applyStopAction(early, "deliver-two")).toBe(early);
  expect(leaveStop(early, "lera")).toMatchObject({
    minute: early.minute,
    cargo: 2,
    at: null,
  });
  const waited = applyStopAction(early, "wait");
  expect(waited).toMatchObject({ minute: oksanaOpens, cargo: 2, at: "oksana" });
  expect(applyStopAction(waited, "wait")).toBe(waited);
  const delivered = applyStopAction(waited, "deliver-two");
  expect(progress(delivered)).toEqual({ addresses: 1, boxes: 2 });
  expect(delivered).toMatchObject({ cargo: 0, minute: oksanaOpens + 6 });
  expect(
    applyStopAction(visit(visit(delivered, "lera"), "oksana"), "deliver-one")
      .delivered.oksana,
  ).toBe(2);
});

test("частичная передача Оксане требует отдельного следующего визита", () => {
  const oksana = visit(createShift(), "oksana", oksanaOpens);
  const partial = applyStopAction(oksana, "deliver-one");
  expect(partial).toMatchObject({
    minute: oksanaOpens + 4,
    cargo: 1,
    delivered: { oksana: 1 },
  });
  expect(progress(partial)).toEqual({ addresses: 0, boxes: 1 });
  expect(applyStopAction(partial, "deliver-one")).toBe(partial);
  expect(leaveStop(partial, "oksana")).toBe(partial);
  expect(arrive(partial, "oksana", partial.minute)).toBe(partial);

  const returned = visit(visit(partial, "warehouse"), "oksana");
  expect(action(returned, "deliver-two")).toBeUndefined();
  const complete = applyStopAction(returned, "deliver-one");
  expect(progress(complete)).toEqual({ addresses: 1, boxes: 2 });
  expect(complete.cargo).toBe(0);

  const empty = visit(complete, "pavel");
  expect(action(empty, "deliver-one")?.disabledReason).toMatch(
    /Пополните груз/,
  );
  expect(applyStopAction(empty, "deliver-one")).toBe(empty);
});

test("более быстрый выбор у Руслана засчитывается только после выдачи следующим рейсом", () => {
  const ruslan = visitRuslan();
  expect(getStopActions(ruslan, storeTimes).bonusPreview).toEqual({
    walk: 15,
    drive: 13,
    faster: "drive",
  });
  const chosen = applyStopAction(ruslan, "drive", storeTimes);
  expect(chosen).toMatchObject({
    minute: ruslan.minute + 5,
    cargo: 0,
    ruslanParking: "drive",
    delivered: { ruslan: 1 },
    bonus: false,
  });
  expect(applyStopAction(chosen, "drive", storeTimes)).toBe(chosen);
  const toStore = leaveStop(chosen, "store", storeTimes.drive);
  const stopped = stopOnRoad(toStore, chosen.minute + 0.75);
  expect(stopped).toMatchObject({
    at: null,
    travelTo: null,
    cargo: 0,
    bonus: false,
  });
  expect(stopped.minute).toBe(chosen.minute + 0.75);
  expect(applyStopAction(stopped, "load")).toBe(stopped);
  const atStore = visit(stopped, "store", chosen.minute + storeTimes.drive);
  expect(atStore.bonus).toBe(false);
  const pickedUp = applyStopAction(atStore, "load");
  expect(pickedUp).toMatchObject({ bonus: true, cargo: 2, store: 0 });
  expect(
    applyStopAction(visit(visit(pickedUp, "warehouse"), "store"), "load").bonus,
  ).toBe(true);

  const otherStop = visit(chosen, "warehouse");
  expect(applyStopAction(visit(otherStop, "store"), "load").bonus).toBe(false);
  const canceled = stopOnRoad(
    leaveStop(chosen, "warehouse"),
    chosen.minute + 0.25,
  );
  expect(applyStopAction(visit(canceled, "store"), "load").bonus).toBe(false);
});

test("оба выбора у Руслана работают, а бонус учитывает равенство, груз, запас и границу смены", () => {
  const ruslan = visitRuslan();
  const walksFaster = { walk: 4, drive: 8 };
  expect(getStopActions(ruslan, walksFaster).bonusPreview?.faster).toBe("walk");
  const walked = applyStopAction(ruslan, "walk", walksFaster);
  expect(walked).toMatchObject({
    minute: ruslan.minute + 3,
    ruslanParking: "walk",
    delivered: { ruslan: 1 },
  });
  expect(applyStopAction(visit(walked, "store"), "load").bonus).toBe(true);

  for (const drive of [6, 6 + 0.001]) {
    const tie = { walk: 8, drive };
    expect(getStopActions(ruslan, tie).bonusPreview).toBeUndefined();
    const chosen = applyStopAction(ruslan, "walk", tie);
    expect(applyStopAction(visit(chosen, "store"), "load").bonus).toBe(false);
  }
  expect(
    getStopActions(visitRuslan(2), storeTimes).bonusPreview,
  ).toBeUndefined();
  let pickedUp = applyStopAction(visit(ruslan, "tamara"), "deliver-one");
  pickedUp = applyStopAction(visit(pickedUp, "store"), "load");
  pickedUp = applyStopAction(visit(pickedUp, "lera"), "deliver-one");
  expect(
    getStopActions(visit(pickedUp, "ruslan"), storeTimes).bonusPreview,
  ).toBeUndefined();

  const before = applyStopAction(visit(createShift(), "pavel"), "deliver-one");
  const tooLate = visit(before, "ruslan", shiftEnd - 12.99);
  expect(getStopActions(tooLate, storeTimes).bonusPreview).toBeUndefined();
  const justFits = visit(before, "ruslan", shiftEnd - 13);
  const chosen = applyStopAction(justFits, "drive", storeTimes);
  const loaded = applyStopAction(visit(chosen, "store", shiftEnd - 4), "load");
  expect(loaded).toMatchObject({
    bonus: true,
    minute: shiftEnd,
    endReason: "time",
  });
});

test("поездки и действия проверяют предел, учитывают точное время и закрывают смену", () => {
  const before = createShift();
  expect(canTravel(before, shiftEnd - shiftStart)).toBe(true);
  expect(canTravel(before, shiftEnd - shiftStart + 0.001)).toBe(false);
  expect(leaveStop(before, "pavel", shiftEnd - shiftStart + 0.001)).toBe(
    before,
  );
  const toPavel = leaveStop(before, "pavel", 10);
  expect(canTravel(toPavel, 1)).toBe(false);
  expect(arrive(toPavel, "lera", shiftStart + 10)).toBe(toPavel);

  const tooLate = visit(before, "pavel", shiftEnd - 2.99);
  expect(action(tooLate, "deliver-one")?.disabledReason).toMatch(
    /после конца смены/,
  );
  expect(applyStopAction(tooLate, "deliver-one")).toBe(tooLate);
  const justFits = visit(before, "pavel", shiftEnd - 3 + 1e-10);
  const delivered = applyStopAction(justFits, "deliver-one");
  expect(delivered).toMatchObject({
    endReason: "time",
    minute: shiftEnd,
    visited: { pavel: true, lera: false },
  });
  expect(progress(delivered)).toEqual({ addresses: 1, boxes: 1 });
  expect(canTravel(delivered, 0)).toBe(false);
  expect(getStopActions(delivered).actions).toEqual([]);
  expect(applyStopAction(delivered, "deliver-one")).toBe(delivered);
  expect(finishShift(delivered)).toBe(delivered);

  const partial = applyStopAction(
    visit(before, "oksana", oksanaOpens),
    "deliver-one",
  );
  const finished = finishShift(partial);
  expect(finished).toMatchObject({
    endReason: "manual",
    minute: partial.minute,
    delivered: { oksana: 1 },
  });
  expect(leaveStop(finished, "lera")).toBe(finished);
});

test("последняя передача закрывает всю смену, включая передачу ровно к сроку", () => {
  let shift = createShift();
  shift = applyStopAction(visit(shift, "pavel"), "deliver-one");
  shift = applyStopAction(visit(shift, "tamara"), "deliver-one");
  shift = transferWarehouseBox(visit(shift, "warehouse"), "load");
  shift = transferWarehouseBox(shift, "load");
  shift = applyStopAction(visit(shift, "lera"), "deliver-one");
  shift = applyStopAction(visit(shift, "ruslan"), "walk");
  shift = applyStopAction(visit(shift, "store"), "load");

  for (const minute of [oksanaOpens, shiftEnd - 6]) {
    const delivered = applyStopAction(
      visit(shift, "oksana", minute),
      "deliver-two",
    );
    expect(delivered).toMatchObject({
      endReason: "complete",
      minute: minute + 6,
      cargo: 0,
    });
    expect(progress(delivered)).toEqual({ addresses: 5, boxes: 6 });
  }
});
