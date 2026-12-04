export type OrderId = "oksana" | "tamara" | "lera" | "ruslan" | "pavel";
export type StopId = "warehouse" | "store" | OrderId;
type RuslanBranch = "walk" | "drive";

interface Order {
  id: OrderId;
  label: string;
  landmark: string;
  boxes: number;
  opensAt?: number;
}

export const shiftStart = 15 * 60 + 40;
export const shiftEnd = 18 * 60 + 25;
export const cargoCapacity = 2;
export const storeLoadMinutes = 4;

const warehouseLoadMinutes = 4;
const timeTolerance = 1e-8;
const deliveryMinutes = { oksana: 4, tamara: 5, lera: 3, pavel: 3 };
const ruslanMinutes = { walk: 3, drive: 5 };

export const orders: readonly Order[] = [
  {
    id: "oksana",
    label: "Оксана",
    landmark: "Дом с бельевыми верёвками во дворе",
    boxes: 2,
    opensAt: 17 * 60,
  },
  {
    id: "tamara",
    label: "Тамара",
    landmark: "Дом у автобусного кольца",
    boxes: 1,
  },
  { id: "lera", label: "Лера", landmark: "Дом возле сквера", boxes: 1 },
  { id: "ruslan", label: "Руслан", landmark: "Девятиэтажка у арки", boxes: 1 },
  {
    id: "pavel",
    label: "Павел Ильич",
    landmark: "Пятиэтажка у булочной",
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
  readonly ruslanParking: RuslanBranch;
  readonly bonusPending: boolean;
  readonly bonus: boolean;
  readonly endReason: "complete" | "time" | "manual" | null;
}

export type ActionId =
  | "load"
  | "deliver-one"
  | "deliver-two"
  | "wait"
  | RuslanBranch;

interface StopAction {
  id: ActionId;
  label: string;
  minutes: number;
  disabledReason?: string;
}

interface StopActions {
  actions: readonly StopAction[];
  message?: string;
  bonusPreview?: { walk: number; drive: number; faster: RuslanBranch };
}

type RuslanStoreTimes = Record<RuslanBranch, number>;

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
    ruslanParking: "walk",
    bonusPending: false,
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

export function durationInSeconds(minutes: number) {
  return Math.round(minutes * 60);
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

function withMinute(shift: Shift, minute: number, complete = false): Shift {
  const atDeadline = minute >= shiftEnd - timeTolerance;
  return {
    ...shift,
    minute: atDeadline ? shiftEnd : minute,
    endReason: complete ? "complete" : atDeadline ? "time" : null,
    bonusPending: !complete && !atDeadline && shift.bonusPending,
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
    bonusPending: shift.bonusPending && destination === "store",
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
      ruslanParking: stop === "ruslan" ? "walk" : shift.ruslanParking,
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
  return { ...shift, endReason: "manual", bonusPending: false };
}

function stopAction(
  shift: Shift,
  id: ActionId,
  label: string,
  minutes: number,
  disabledReason?: string,
): StopAction {
  return {
    id,
    label,
    minutes,
    disabledReason:
      disabledReason ??
      (canSpend(shift, minutes)
        ? undefined
        : "Действие закончится после конца смены."),
  };
}

function ruslanBonus(
  shift: Shift,
  storeTimes?: RuslanStoreTimes,
): StopActions["bonusPreview"] {
  if (shift.cargo !== 1 || shift.store !== cargoCapacity || !storeTimes) return;
  const { walk, drive } = storeTimes;
  if (
    !Number.isFinite(walk) ||
    !Number.isFinite(drive) ||
    walk < 0 ||
    drive < 0
  )
    return;

  const walkTotal = ruslanMinutes.walk + walk + storeLoadMinutes;
  const driveTotal = ruslanMinutes.drive + drive + storeLoadMinutes;
  if (durationInSeconds(walkTotal) === durationInSeconds(driveTotal)) return;

  const faster = walkTotal < driveTotal ? "walk" : "drive";
  if (!canSpend(shift, Math.min(walkTotal, driveTotal))) return;
  return { walk: walkTotal, drive: driveTotal, faster };
}

export function getStopActions(
  shift: Shift,
  storeTimes?: RuslanStoreTimes,
): StopActions {
  if (!shift.at || shift.endReason) return { actions: [] };
  if (shift.at === "warehouse") {
    const free = cargoCapacity - shift.cargo;
    const boxes = Math.min(free, shift.warehouse);
    const label = boxes === 1 ? "Загрузить коробку" : "Загрузить коробки";
    const reason =
      shift.warehouse === 0
        ? "На складе больше нет коробок."
        : free === 0
          ? "В кузове нет свободных мест."
          : undefined;
    return {
      actions: [stopAction(shift, "load", label, warehouseLoadMinutes, reason)],
    };
  }
  if (shift.at === "store") {
    const reason =
      shift.store === 0
        ? "Партия из двух коробок уже получена."
        : shift.cargo > 0
          ? "Для двух коробок нужен пустой кузов."
          : undefined;
    return {
      actions: [
        stopAction(
          shift,
          "load",
          "Получить две коробки",
          storeLoadMinutes,
          reason,
        ),
      ],
    };
  }

  const order = orders.find(({ id }) => id === shift.at);
  if (!order) return { actions: [] };
  const remaining = order.boxes - shift.delivered[order.id];
  if (remaining === 0) return { actions: [], message: "Заказ выполнен." };
  if (shift.servedVisit) {
    return {
      actions: [],
      message: "За оставшейся коробкой нужен отдельный визит.",
    };
  }

  if (order.opensAt !== undefined && shift.minute < order.opensAt) {
    return {
      actions: [
        stopAction(
          shift,
          "wait",
          "Дождаться 17:00",
          order.opensAt - shift.minute,
        ),
      ],
      message: "Оксана принимает с 17:00.",
    };
  }

  const emptyCargo =
    shift.cargo === 0 ? "Пополните груз, чтобы передать коробку." : undefined;
  if (order.id === "ruslan") {
    return {
      actions: [
        stopAction(
          shift,
          "walk",
          "Донести пешком",
          ruslanMinutes.walk,
          emptyCargo,
        ),
        stopAction(
          shift,
          "drive",
          "Объехать дом",
          ruslanMinutes.drive,
          emptyCargo,
        ),
      ],
      bonusPreview: ruslanBonus(shift, storeTimes),
    };
  }

  const actions = [
    stopAction(
      shift,
      "deliver-one",
      "Передать коробку",
      deliveryMinutes[order.id],
      emptyCargo,
    ),
  ];
  if (remaining === 2) {
    const needsTwo =
      shift.cargo < 2 ? "В кузове должно быть две коробки." : undefined;
    actions.push(
      stopAction(shift, "deliver-two", "Передать две коробки", 6, needsTwo),
    );
  }
  return { actions };
}

export function applyStopAction(
  shift: Shift,
  id: ActionId,
  storeTimes?: RuslanStoreTimes,
): Shift {
  const { actions, bonusPreview } = getStopActions(shift, storeTimes);
  const action = actions.find((option) => option.id === id);
  if (!shift.at || !action || action.disabledReason) return shift;

  const minute = shift.minute + action.minutes;
  if (id === "wait") return withMinute(shift, minute);
  if (shift.at === "warehouse") {
    const boxes = Math.min(cargoCapacity - shift.cargo, shift.warehouse);
    return withMinute(
      {
        ...shift,
        cargo: shift.cargo + boxes,
        warehouse: shift.warehouse - boxes,
      },
      minute,
    );
  }
  if (shift.at === "store") {
    return withMinute(
      {
        ...shift,
        cargo: shift.store,
        store: 0,
        bonus: shift.bonus || shift.bonusPending,
        bonusPending: false,
      },
      minute,
    );
  }

  const boxes = id === "deliver-two" ? 2 : 1;
  const delivered = {
    ...shift.delivered,
    [shift.at]: shift.delivered[shift.at] + boxes,
  };
  const ruslanBranch = id === "walk" || id === "drive" ? id : undefined;
  const complete = orders.every((order) => delivered[order.id] === order.boxes);
  return withMinute(
    {
      ...shift,
      cargo: shift.cargo - boxes,
      delivered,
      servedVisit: true,
      ruslanParking: ruslanBranch ?? shift.ruslanParking,
      bonusPending:
        ruslanBranch !== undefined && bonusPreview?.faster === ruslanBranch,
    },
    minute,
    complete,
  );
}
