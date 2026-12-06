import type { QuestState } from "./quests";

export type OrderId = "oksana" | "tamara" | "lera" | "ruslan" | "pavel";
export type StopId = "warehouse" | "store" | OrderId;

interface Order {
  id: OrderId;
  label: string;
  address: string;
  note: string;
  boxes: number;
  opensAt?: number;
}

export const shiftStart = 15 * 60 + 40;
export const shiftEnd = 18 * 60 + 30;
export const cargoCapacity = 2;
export const warehouseCapacity = 6;
export const storeLoadMinutes = 4;

const warehouseHandlingMinutes = 4;
const timeTolerance = 1e-8;

export const orders: readonly Order[] = [
  {
    id: "oksana",
    label: "Оксана",
    address: "ул. Тёплых Окон, д. 12",
    note: "Я дома с пяти. Если получится привезти обе коробки сразу, будет очень кстати",
    boxes: 2,
    opensAt: 17 * 60,
  },
  {
    id: "tamara",
    label: "Тамара",
    address: "ул. Липовая, д. 14",
    note: "Поднимитесь, пожалуйста, до квартиры. Надолго оставить папу одного не могу",
    boxes: 1,
  },
  {
    id: "lera",
    label: "Лера",
    address: "ул. Левитана, д. 8",
    note: "Напишите, когда будете у двери, пожалуйста. Домофон я не слышу",
    boxes: 1,
  },
  {
    id: "ruslan",
    label: "Руслан",
    address: "Кирпичный пер., д. 9",
    note: "Я на первом этаже, буду дома. Спасибо, что заедете",
    boxes: 1,
  },
  {
    id: "pavel",
    label: "Павел Ильич",
    address: "ул. Пушистиков, д. 5",
    note: "Я дома. Звоните. За приёмку отвечаю лично",
    boxes: 1,
  },
];

export interface Shift {
  readonly minute: number;
  readonly at: StopId | null;
  readonly travelTo: StopId | null;
  readonly cargo: number;
  readonly warehouse: number;
  readonly store: number;
  readonly delivered: Readonly<Record<OrderId, number>>;
  readonly visited: Readonly<Record<OrderId, boolean>>;
  readonly servedVisit: boolean;
  readonly bonus: boolean;
  readonly endReason: "complete" | "time" | "manual" | null;
}

export type ActionId = "load";

export type WarehouseTransfer = "load" | "unload";

interface StopAction {
  id: ActionId;
  label: string;
  minutes: number;
  disabledReason?: string;
}

interface StopActions {
  actions: readonly StopAction[];
  message?: string;
}

export function createShift(): Shift {
  return {
    minute: shiftStart,
    at: "warehouse",
    travelTo: null,
    cargo: cargoCapacity,
    warehouse: 2,
    store: 2,
    delivered: { oksana: 0, tamara: 0, lera: 0, ruslan: 0, pavel: 0 },
    visited: {
      oksana: false,
      tamara: false,
      lera: false,
      ruslan: false,
      pavel: false,
    },
    servedVisit: false,
    bonus: false,
    endReason: null,
  };
}

export function progress({ delivered }: Shift) {
  let addresses = 0;
  let boxes = 0;
  for (const order of orders) {
    const count = delivered[order.id];
    if (count === order.boxes) addresses += 1;
    boxes += count;
  }
  return { addresses, boxes };
}

function canSpend(shift: Shift, minutes: number) {
  return (
    shift.endReason === null &&
    Number.isFinite(minutes) &&
    minutes >= 0 &&
    shift.minute + minutes <= shiftEnd + timeTolerance
  );
}

export function canTravel(shift: Shift, minutes: number) {
  return shift.travelTo === null && canSpend(shift, minutes);
}

function withMinute(shift: Shift, minute: number): Shift {
  const atDeadline = minute >= shiftEnd - timeTolerance;
  return {
    ...shift,
    minute: atDeadline ? shiftEnd : minute,
    endReason: atDeadline ? "time" : null,
  };
}

export function leaveStop(
  shift: Shift,
  destination: StopId,
  minutes = 0,
): Shift {
  if (shift.at === destination || !canTravel(shift, minutes)) return shift;
  return {
    ...shift,
    at: null,
    travelTo: destination,
  };
}

export function arrive(shift: Shift, stop: StopId, minute: number): Shift {
  if (shift.travelTo !== stop || !canSpend(shift, minute - shift.minute))
    return shift;
  return withMinute(
    {
      ...shift,
      at: stop,
      travelTo: null,
      visited:
        stop === "warehouse" || stop === "store"
          ? shift.visited
          : { ...shift.visited, [stop]: true },
      servedVisit: false,
    },
    minute,
  );
}

export function stopOnRoad(shift: Shift, minute: number): Shift {
  if (!shift.travelTo || !canSpend(shift, minute - shift.minute)) return shift;
  return withMinute({ ...shift, travelTo: null }, minute);
}

export function finishShift(shift: Shift): Shift {
  if (shift.endReason || shift.travelTo) return shift;
  return { ...shift, endReason: "manual" };
}

export function warehouseTransferOptions(
  shift: Shift,
  direction: WarehouseTransfer,
) {
  const minutes = shift.servedVisit ? 0 : warehouseHandlingMinutes;
  let disabledReason: string | undefined;
  if (shift.endReason) {
    disabledReason = "Смена завершена.";
  } else if (shift.at !== "warehouse" || shift.travelTo) {
    disabledReason = "Коробки можно переложить на складе.";
  } else if (direction === "load") {
    if (shift.warehouse === 0) {
      disabledReason = "На складе нет коробок.";
    } else if (shift.cargo >= cargoCapacity) {
      disabledReason = "Багажник заполнен.";
    }
  } else if (shift.cargo === 0) {
    disabledReason = "В багажнике нет коробок.";
  } else if (shift.warehouse >= warehouseCapacity) {
    disabledReason = "Склад заполнен.";
  }
  if (!disabledReason && !canSpend(shift, minutes)) {
    disabledReason = "Действие закончится после конца смены.";
  }
  return { minutes, disabledReason };
}

export function transferWarehouseBox(
  shift: Shift,
  direction: WarehouseTransfer,
): Shift {
  const { minutes, disabledReason } = warehouseTransferOptions(
    shift,
    direction,
  );
  if (disabledReason) return shift;

  const loaded = direction === "load" ? 1 : -1;
  return withMinute(
    {
      ...shift,
      cargo: shift.cargo + loaded,
      warehouse: shift.warehouse - loaded,
      servedVisit: true,
    },
    shift.minute + minutes,
  );
}

export function getStopActions(shift: Shift): StopActions {
  if (shift.at !== "store" || shift.travelTo || shift.endReason)
    return { actions: [] };
  let disabledReason: string | undefined;
  if (shift.store === 0) {
    disabledReason = "Партия из двух коробок уже получена.";
  } else if (shift.cargo > 0) {
    disabledReason = "Для двух коробок нужен пустой кузов.";
  } else if (!canSpend(shift, storeLoadMinutes)) {
    disabledReason = "Действие закончится после конца смены.";
  }
  return {
    actions: [
      {
        id: "load",
        label: "Получить две коробки",
        minutes: storeLoadMinutes,
        disabledReason,
      },
    ],
  };
}

export function applyStopAction(shift: Shift, id: ActionId): Shift {
  const action = getStopActions(shift).actions.find(
    (option) => option.id === id,
  );
  if (!action || action.disabledReason) return shift;
  return withMinute(
    { ...shift, cargo: shift.store, store: 0 },
    shift.minute + action.minutes,
  );
}

export function applyQuestProgress(shift: Shift, quest: QuestState): Shift {
  if (
    shift.at !== quest.id ||
    shift.travelTo ||
    !canSpend(shift, quest.minute - shift.minute)
  ) {
    return shift;
  }

  const boxes = quest.delivered - shift.delivered[quest.id];
  if (boxes < 0 || shift.cargo - boxes !== quest.cargo) return shift;

  const delivered = boxes
    ? { ...shift.delivered, [quest.id]: quest.delivered }
    : shift.delivered;
  let endReason: Shift["endReason"] = null;
  if (quest.exit === "results") {
    endReason = orders.every((order) => delivered[order.id] === order.boxes)
      ? "complete"
      : "time";
  }
  return {
    ...shift,
    minute: quest.minute,
    cargo: quest.cargo,
    delivered,
    servedVisit: quest.servedVisit,
    bonus: shift.bonus || quest.bonus > 0,
    endReason,
  };
}
