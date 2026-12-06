import { expect, test } from "@playwright/test";
import {
  chooseQuestAction,
  type QuestInput,
  type QuestState,
  questView,
  startQuest,
} from "../src/game/quests";
import {
  applyQuestProgress,
  applyStopAction,
  arrive,
  canTravel,
  createShift,
  finishShift,
  getStopActions,
  leaveStop,
  type OrderId,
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

function visit(shift: Shift, destination: StopId, minute = shift.minute + 1) {
  return arrive(
    leaveStop(shift, destination, minute - shift.minute),
    destination,
    minute,
  );
}

function scene(shift: Shift, id: OrderId, firstVisit = true) {
  return startQuest({
    id,
    minute: shift.minute,
    cargo: shift.cargo as QuestInput["cargo"],
    delivered: shift.delivered[id],
    servedVisit: shift.servedVisit,
    firstVisit,
    lastDelivery: orders.every(
      (order) => order.id === id || shift.delivered[order.id] === order.boxes,
    ),
  });
}

function advance(shift: Shift, quest: QuestState, ...actions: string[]) {
  for (const id of actions) {
    const next = chooseQuestAction(quest, id, quest.revision);
    expect(next, `Quest should accept ${id} in ${quest.phase}`).not.toBe(quest);
    quest = next;
    shift = applyQuestProgress(shift, quest);
  }
  return { shift, quest };
}

function deliver(shift: Shift, id: OrderId) {
  const actions =
    id === "ruslan"
      ? ["walk", "give", "map"]
      : id === "lera"
        ? ["text", "silent", "map"]
        : [
            "climb",
            "ring",
            "give",
            ...(id === "tamara" ? ["next", "decline"] : []),
            ...(id === "pavel" ? ["descend"] : []),
            "map",
          ];
  return advance(shift, scene(shift, id), ...actions).shift;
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
  let shift = deliver(visit(createShift(), "pavel"), "pavel");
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

  shift = deliver(visit(loadedOne, "tamara"), "tamara");
  shift = deliver(visit(shift, "lera"), "lera");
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
  let shift = deliver(visit(createShift(), "pavel"), "pavel");
  shift = deliver(visit(shift, "tamara"), "tamara");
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
  const delivered = deliver(visit(createShift(), "pavel"), "pavel");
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
  let shift = visit(deliver(visit(createShift(), "pavel"), "pavel"), "store");
  expect(getStopActions(shift).actions[0]?.disabledReason).toBe(
    "Для двух коробок нужен пустой кузов.",
  );
  expect(applyStopAction(shift, "load")).toBe(shift);

  shift = deliver(visit(shift, "lera"), "lera");
  shift = visit(shift, "store");
  const loaded = applyStopAction(shift, "load");
  expect(loaded).toMatchObject({
    cargo: 2,
    store: 0,
    minute: shift.minute + 4,
  });
  shift = deliver(visit(loaded, "tamara"), "tamara");
  shift = visit(shift, "store");
  expect(getStopActions(shift).actions[0]?.disabledReason).toBe(
    "Партия из двух коробок уже получена.",
  );
  expect(applyStopAction(shift, "load")).toBe(shift);
});

test("ранний приезд к Оксане сохраняется при ожидании и исключает бонус", () => {
  const early = visit(createShift(), "oksana", oksanaOpens - 0.75);
  const initial = scene(early, "oksana");
  expect(questView(initial).actions).toContainEqual({
    id: "wait",
    label: "Дождаться 17:00",
    minutes: 0.75,
  });
  expect(leaveStop(early, "lera")).toMatchObject({
    minute: early.minute,
    cargo: 2,
    at: null,
  });
  const opened = advance(early, initial, "wait", "climb", "ring");
  expect(opened.shift).toMatchObject({
    minute: oksanaOpens + 2,
    cargo: 2,
    at: "oksana",
  });
  const delivered = advance(opened.shift, opened.quest, "give-two", "map");
  expect(progress(delivered.shift)).toEqual({ addresses: 1, boxes: 2 });
  expect(delivered.shift).toMatchObject({
    cargo: 0,
    minute: oksanaOpens + 2,
    bonus: false,
  });

  const cameBack = visit(visit(early, "warehouse"), "oksana");
  const returned = advance(
    cameBack,
    scene(cameBack, "oksana", false),
    "climb",
    "ring",
    "give-two",
  );
  expect(returned.shift.bonus).toBe(false);
});

test("частичная передача Оксане требует нового визита", () => {
  const pavel = deliver(visit(createShift(), "pavel"), "pavel");
  const oksana = visit(pavel, "oksana", oksanaOpens);
  const partial = deliver(oksana, "oksana");
  expect(partial).toMatchObject({
    minute: oksanaOpens + 2,
    cargo: 0,
    delivered: { oksana: 1 },
    servedVisit: true,
  });
  expect(progress(partial)).toEqual({ addresses: 1, boxes: 2 });
  expect(questView(scene(partial, "oksana", false)).actions).toEqual([
    { id: "map", label: "На карту" },
  ]);
  expect(leaveStop(partial, "oksana")).toBe(partial);
  expect(arrive(partial, "oksana", partial.minute)).toBe(partial);

  const loaded = transferWarehouseBox(visit(partial, "warehouse"), "load");
  const back = visit(loaded, "oksana");
  expect(back.servedVisit).toBe(false);
  const complete = advance(
    back,
    scene(back, "oksana", false),
    "climb",
    "ring",
    "give",
    "map",
  );
  expect(progress(complete.shift)).toEqual({ addresses: 2, boxes: 3 });
  expect(complete.shift).toMatchObject({ cargo: 0, bonus: false });
  const empty = visit(complete.shift, "tamara");
  expect(questView(scene(empty, "tamara")).art).toBe("empty");
});

test("две коробки Оксане с первого визита дают один бонус", () => {
  const atOksana = visit(createShift(), "oksana", oksanaOpens);
  const handedOver = advance(
    atOksana,
    scene(atOksana, "oksana"),
    "climb",
    "ring",
    "give-two",
  );
  expect(handedOver.shift).toMatchObject({
    minute: oksanaOpens + 2,
    cargo: 0,
    delivered: { oksana: 2 },
    bonus: true,
  });
  expect(getStopActions(handedOver.shift).actions).toEqual([]);
  const afterStore = applyStopAction(visit(handedOver.shift, "store"), "load");
  expect(afterStore).toMatchObject({ cargo: 2, store: 0, bonus: true });
  expect(applyQuestProgress(afterStore, handedOver.quest)).toBe(afterStore);
  const back = visit(afterStore, "oksana");
  expect(questView(scene(back, "oksana", false)).text).toBe("Заказ выполнен.");
  expect(applyQuestProgress(back, handedOver.quest)).toBe(back);
});

test("скрытая задержка Руслана входит во время смены после передачи", () => {
  const atRuslan = visit(createShift(), "ruslan", shiftEnd - 6);
  const handedOver = advance(
    atRuslan,
    scene(atRuslan, "ruslan"),
    "drive",
    "give",
  );
  expect(handedOver.shift).toMatchObject({
    minute: shiftEnd - 4,
    cargo: 1,
    delivered: { ruslan: 1 },
    endReason: null,
  });
  const queued = advance(handedOver.shift, handedOver.quest, "map", "queue");
  expect(queued.shift).toMatchObject({ minute: shiftEnd, endReason: null });
  expect(queued.quest.exit).toBeNull();
  const ended = advance(queued.shift, queued.quest, "results");
  expect(ended.shift).toMatchObject({
    minute: shiftEnd,
    endReason: "time",
    delivered: { ruslan: 1 },
    bonus: false,
  });
  expect(progress(ended.shift)).toEqual({ addresses: 1, boxes: 1 });
  expect(canTravel(ended.shift, 0)).toBe(false);
  expect(getStopActions(ended.shift).actions).toEqual([]);
  expect(finishShift(ended.shift)).toBe(ended.shift);
});

test("поездки проверяют предел, а прерванная поездка учитывает пройденное время", () => {
  const before = createShift();
  expect(canTravel(before, shiftEnd - shiftStart)).toBe(true);
  expect(canTravel(before, shiftEnd - shiftStart + 0.001)).toBe(false);
  expect(leaveStop(before, "pavel", shiftEnd - shiftStart + 0.001)).toBe(
    before,
  );
  const toPavel = leaveStop(before, "pavel", 10);
  expect(canTravel(toPavel, 1)).toBe(false);
  expect(arrive(toPavel, "lera", shiftStart + 10)).toBe(toPavel);
  const stopped = stopOnRoad(toPavel, shiftStart + 2.75);
  expect(stopped).toMatchObject({
    at: null,
    travelTo: null,
    minute: shiftStart + 2.75,
    visited: { pavel: false },
  });
  expect(finishShift(stopped)).toMatchObject({ endReason: "manual" });
  const reachedLimit = visit(before, "pavel", shiftEnd);
  expect(reachedLimit).toMatchObject({ minute: shiftEnd, endReason: "time" });
});

test("последняя передача оставляет время на подарок и завершает смену после прощания", () => {
  let shift = createShift();
  shift = deliver(visit(shift, "tamara"), "tamara");
  shift = deliver(visit(shift, "lera"), "lera");
  shift = applyStopAction(visit(shift, "store"), "load");
  const oksana = visit(shift, "oksana", oksanaOpens);
  shift = advance(
    oksana,
    scene(oksana, "oksana"),
    "climb",
    "ring",
    "give-two",
    "map",
  ).shift;
  shift = transferWarehouseBox(visit(shift, "warehouse"), "load");
  shift = transferWarehouseBox(shift, "load");
  shift = deliver(visit(shift, "ruslan"), "ruslan");

  const pavel = visit(shift, "pavel", shiftEnd - 7);
  const delivered = advance(
    pavel,
    scene(pavel, "pavel"),
    "climb",
    "ring",
    "give",
  );
  expect(delivered.shift).toMatchObject({
    minute: shiftEnd - 5,
    cargo: 0,
    endReason: null,
  });
  expect(progress(delivered.shift)).toEqual({ addresses: 5, boxes: 6 });
  const gifted = advance(
    delivered.shift,
    delivered.quest,
    "descend",
    "treat",
    "next",
  );
  expect(gifted.shift).toMatchObject({
    minute: shiftEnd,
    store: delivered.shift.store,
    at: "pavel",
    endReason: null,
  });
  const ended = advance(gifted.shift, gifted.quest, "results");
  expect(ended.shift).toMatchObject({
    endReason: "complete",
    minute: shiftEnd,
    cargo: 0,
    bonus: true,
  });
});
