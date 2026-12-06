import { expect, test } from "@playwright/test";
import { getQuestCompletion } from "../src/game/quest-completion";
import {
  chooseQuestAction,
  QUEST_END_MINUTE,
  type QuestState,
  questTriggerProgress,
  questView,
  RUSLAN_TRIGGER_PROGRESS,
  reopenQuest,
  startQuest,
} from "../src/game/quests";
import { createShift } from "../src/game/shift";

const afternoon = 17 * 60 + 10;

test("карточка доставки показывает остаток заданий и бонус только этого визита", () => {
  const deliveries = { ...createShift().delivered, pavel: 1, oksana: 1 };
  const visit = startQuest({ id: "lera", minute: afternoon, cargo: 1 });
  const handed = choose(choose(visit, "text"), "silent");
  expect(getQuestCompletion(visit, handed, deliveries)).toBeNull();
  const exit = choose(handed, "map");
  expect(getQuestCompletion(visit, exit, deliveries)).toEqual({
    id: "lera",
    name: "Лера",
    bonus: 0,
    remaining: [
      { id: "oksana", name: "Оксана", boxes: 1 },
      { id: "tamara", name: "Тамара", boxes: 1 },
      { id: "ruslan", name: "Руслан", boxes: 1 },
    ],
  });
  const reopened = reopenQuest(exit);
  expect(
    getQuestCompletion(reopened, choose(reopened, "map"), deliveries),
  ).toBeNull();
});

test("итог визита появляется после полного заказа и показывает пустой список после последней доставки", () => {
  const deliveries = { oksana: 0, lera: 1, ruslan: 1, tamara: 1, pavel: 1 };
  const partial = startQuest({
    id: "oksana",
    minute: afternoon,
    cargo: 1,
    lastDelivery: true,
  });
  expect(
    getQuestCompletion(
      partial,
      choose(choose(reachRecipient(partial), "give"), "map"),
      deliveries,
    ),
  ).toBeNull();
  expect(
    getQuestCompletion(partial, choose(partial, "map"), deliveries),
  ).toBeNull();

  const pair = startQuest({
    id: "oksana",
    minute: afternoon,
    cargo: 2,
    lastDelivery: true,
  });
  const exit = choose(choose(reachRecipient(pair), "give-two"), "results");
  expect(getQuestCompletion(pair, exit, deliveries)).toEqual({
    id: "oksana",
    name: "Оксана",
    bonus: 1,
    remaining: [],
  });
});

function option(state: QuestState, id: string) {
  const action = questView(state).actions.find((action) => action.id === id);
  if (!action) throw new Error(`Expected available quest action "${id}"`);
  return action;
}

function choose(state: QuestState, id: string) {
  expect(option(state, id).disabledReason).toBeUndefined();
  const next = chooseQuestAction(state, id, state.revision);
  expect(next).not.toBe(state);
  return next;
}

function expectExitAction(state: QuestState, destination: "map" | "results") {
  expect(state.exit).toBeNull();
  expect(questView(state).actions).toEqual([
    expect.objectContaining({
      id: destination,
      label: destination === "map" ? "На карту" : "К итогам",
    }),
  ]);
}

function reachRecipient(state: QuestState) {
  expect(questView(state).art).toBe("parked-yard");
  expect(option(state, "climb")).toMatchObject({
    label: "Подняться",
    minutes: 1,
  });
  const landing = choose(state, "climb");
  expect(questView(landing).art).toBe(`${state.id}-closed`);
  expect(option(landing, "ring")).toMatchObject({
    label: "Позвонить",
    minutes: 1,
  });
  expect(landing).toMatchObject({
    minute: state.minute + 1,
    cargo: state.cargo,
    delivered: state.delivered,
  });
  const door = choose(landing, "ring");
  expect(door).toMatchObject({
    minute: state.minute + 2,
    cargo: state.cargo,
    delivered: state.delivered,
  });
  expect(chooseQuestAction(door, "ring", landing.revision)).toBe(door);
  return door;
}

test("Руслан: объезд показывает две минуты, очередь появляется только после передачи", () => {
  expect(RUSLAN_TRIGGER_PROGRESS).toBe(0.8);
  expect(questTriggerProgress("ruslan", 0)).toBe(0.8);
  expect(questTriggerProgress("ruslan", 1)).toBe(1);
  expect(questTriggerProgress("lera", 0)).toBe(1);
  const start = startQuest({ id: "ruslan", minute: afternoon, cargo: 2 });
  expect(start.parking).toBe("approach");
  expect(questView(start).topMessage).toBe(
    "Да, во дворе дорогу укладывают. У нас и без этого двор всегда проблемный был :\\",
  );
  expect(option(start, "walk").minutes).toBe(5);
  expect(option(start, "drive").minutes).toBe(2);
  expect(questView(start).text).not.toMatch(/7 минут|в очереди/);
  expect(questView(start).actions.map(({ id }) => id)).not.toContain("queue");

  const door = choose(start, "drive");
  expect(questView(door).art).toBe("ruslan-door");
  expect(door).toMatchObject({ minute: afternoon + 2, cargo: 2, delivered: 0 });

  const thanks = choose(door, "give");
  expect(questView(thanks).art).toBe("ruslan-thanks");
  expect(questView(thanks).actions.map(({ label }) => label)).toEqual([
    "На карту",
  ]);
  expect(thanks).toMatchObject({
    minute: afternoon + 2,
    cargo: 1,
    delivered: 1,
    exit: null,
  });
  expect(chooseQuestAction(thanks, "give", door.revision)).toBe(thanks);

  const queue = choose(thanks, "map");
  expect(questView(queue).art).toBe("ruslan-queue");
  expect(queue).toMatchObject({ minute: afternoon + 2, exit: null });

  const cleared = choose(queue, "queue");
  expect(questView(cleared).art).toBe("ruslan-cleared");
  expect(cleared).toMatchObject({
    minute: afternoon + 9,
    cargo: 1,
    delivered: 1,
    parking: "home",
  });
  expect(chooseQuestAction(cleared, "queue", queue.revision)).toBe(cleared);
  expectExitAction(cleared, "map");
  expect(choose(cleared, "map").exit).toBe("map");

  const onFootThanks = choose(choose(start, "walk"), "give");
  expect(questView(onFootThanks).art).toBe("ruslan-thanks");
  expect(questView(onFootThanks).actions.map(({ label }) => label)).toEqual([
    "На карту",
  ]);
  const onFootExit = choose(onFootThanks, "map");
  expect(onFootExit).toMatchObject({
    minute: afternoon + 5,
    cargo: 1,
    delivered: 1,
    parking: cleared.parking,
    exit: "map",
  });

  const lastStop = startQuest({
    id: "ruslan",
    minute: afternoon,
    cargo: 1,
    lastDelivery: true,
  });
  const lastOnFoot = choose(choose(lastStop, "walk"), "give");
  expectExitAction(lastOnFoot, "results");
  expect(choose(lastOnFoot, "results")).toMatchObject({
    exit: "results",
    parking: "home",
  });
  const lastDrive = choose(choose(lastStop, "drive"), "give");
  expect(option(lastDrive, "map").label).toBe("На карту");
  const lastQueue = choose(lastDrive, "map");
  expect(questView(lastQueue).art).toBe("ruslan-queue");
  const lastCleared = choose(lastQueue, "queue");
  expectExitAction(lastCleared, "results");
});

test("Руслан: пустой кузов возвращает на карту, а очередь у границы не отменяет коробку", () => {
  const empty = startQuest({ id: "ruslan", minute: afternoon, cargo: 0 });
  expect(questView(empty).art).toBe("empty");
  expect(questView(empty).actions.map(({ id }) => id)).toEqual(["map"]);
  const closed = choose(empty, "map");
  expect(closed).toMatchObject({
    minute: afternoon,
    exit: "map",
    parking: "approach",
    delivered: 0,
  });

  const late = startQuest({
    id: "ruslan",
    minute: QUEST_END_MINUTE - 3,
    cargo: 1,
  });
  expect(option(late, "walk").disabledReason).toBeTruthy();
  expect(chooseQuestAction(late, "walk", late.revision)).toBe(late);
  const thanks = choose(choose(late, "drive"), "give");
  const queue = choose(thanks, "map");
  const cleared = choose(queue, "queue");
  expect(questView(cleared).text).toBe(
    "Смена закончилась, пока машины стояли.",
  );
  expect(cleared).toMatchObject({
    minute: QUEST_END_MINUTE,
    delivered: 1,
    parking: "home",
  });
  expectExitAction(cleared, "results");
  expect(choose(cleared, "results").exit).toBe("results");
});

test("Оксана: обе коробки при первом своевременном приезде дают балл один раз", () => {
  const first = reachRecipient(
    startQuest({
      id: "oksana",
      minute: 17 * 60,
      cargo: 2,
      firstVisit: true,
    }),
  );
  expect(questView(first).art).toBe("oksana-door-pair");
  expect(questView(first).actions.map(({ id }) => id)).not.toContain("give");
  const done = choose(first, "give-two");
  expect(questView(done).art).toBe("oksana-farewell-two");
  expect(done).toMatchObject({
    minute: 17 * 60 + 2,
    cargo: 0,
    delivered: 2,
    bonus: 1,
  });
  expect(chooseQuestAction(done, "give-two", first.revision)).toBe(done);
  expectExitAction(done, "map");
});

test("Оксана: ожидание после раннего приезда открывает передачу без балла", () => {
  const first = startQuest({
    id: "oksana",
    minute: 17 * 60 - 8,
    cargo: 2,
    firstVisit: true,
  });
  expect(questView(first).art).toBe("oksana-yard");
  expect(option(first, "wait").minutes).toBe(8);
  expect(option(first, "map").label).toBe("На карту");
  const open = choose(first, "wait");
  expect(open.minute).toBe(17 * 60);
  const door = reachRecipient(open);
  expect(choose(door, "give-two")).toMatchObject({
    minute: 17 * 60 + 2,
    cargo: 0,
    delivered: 2,
    bonus: 0,
  });
});

test("Оксана: частичную передачу можно закончить только при новом визите", () => {
  const first = reachRecipient(
    startQuest({ id: "oksana", minute: afternoon, cargo: 1 }),
  );
  const delivered = choose(first, "give");
  expect(questView(delivered).art).toBe("oksana-farewell-one");
  expect(delivered).toMatchObject({
    minute: afternoon + 2,
    cargo: 0,
    delivered: 1,
    servedVisit: true,
    bonus: 0,
  });
  expectExitAction(delivered, "map");
  const reopened = reopenQuest(choose(delivered, "map"));
  expect(questView(reopened).art).toBe("oksana-farewell-one");
  expect(questView(reopened).text).toMatch(/1 из 2|следующ/);
  expect(questView(reopened).actions.map(({ id }) => id)).not.toContain("give");

  const returned = reachRecipient(
    startQuest({
      id: "oksana",
      minute: afternoon + 15,
      cargo: 2,
      delivered: 1,
      firstVisit: false,
    }),
  );
  expect(questView(returned).actions.map(({ id }) => id)).not.toContain(
    "give-two",
  );
  const second = choose(returned, "give");
  expect(questView(second).art).toBe("oksana-farewell-one");
  expect(second).toMatchObject({
    cargo: 1,
    delivered: 2,
    bonus: 0,
  });
  expectExitAction(second, "map");
});

test("Лера: три подписи звонка и стука меняются независимо, сообщение открывает передачу", () => {
  const closed = startQuest({ id: "lera", minute: afternoon, cargo: 1 });
  expect(option(closed, "ring").minutes).toBe(1);
  expect(option(closed, "knock").minutes).toBe(1);
  expect(option(closed, "text")).toMatchObject({
    label: "Написать сообщение",
    minutes: 1,
  });

  const ringLabels = [option(closed, "ring").label];
  const knockLabels = [option(closed, "knock").label];
  let waiting = closed;
  for (let click = 0; click < 3; click += 1) {
    const rung = choose(waiting, "ring");
    expect(option(rung, "knock").label).toBe(knockLabels[click]);
    ringLabels.push(option(rung, "ring").label);
    expect(chooseQuestAction(rung, "ring", waiting.revision)).toBe(rung);

    waiting = choose(rung, "knock");
    expect(option(waiting, "ring").label).toBe(ringLabels[click + 1]);
    knockLabels.push(option(waiting, "knock").label);
  }
  expect(ringLabels).toEqual([
    "Позвонить",
    "Позвонить ещё",
    "Позвонить снова",
    "Позвонить",
  ]);
  expect(knockLabels).toEqual([
    "Постучать",
    "Постучать ещё",
    "Постучать снова",
    "Постучать",
  ]);
  expect(questView(waiting).art).toBe("lera-closed");
  expect(waiting.minute).toBe(afternoon + 6);

  const open = choose(waiting, "text");
  expect(open.minute).toBe(afternoon + 7);
  expect(questView(open).art).toBe("lera-door");
  expect(questView(open).actions.map(({ label }) => label)).toEqual([
    "Громко поздороваться и передать коробку",
    "Улыбнуться, кивнуть и передать коробку",
  ]);
  for (const id of ["greet", "silent"]) {
    expect(option(open, id).minutes ?? 0).toBe(0);
    const delivered = choose(open, id);
    expect(delivered).toMatchObject({
      minute: afternoon + 7,
      cargo: 0,
      delivered: 1,
      phase: "lera-delivered",
    });
    expect(questView(delivered).art).toBe("lera-delivered");
    if (id === "greet") {
      expect(questView(delivered).text).toContain(
        "Лера подхватывает коробку, кивает и улыбается.",
      );
    }
    expectExitAction(delivered, "map");
    expect(choose(delivered, "map").exit).toBe("map");
  }

  const lastStop = startQuest({
    id: "lera",
    minute: afternoon,
    cargo: 1,
    lastDelivery: true,
  });
  const lastHandoff = choose(choose(lastStop, "text"), "silent");
  expectExitAction(lastHandoff, "results");
  expect(choose(lastHandoff, "results").exit).toBe("results");

  const tooLate = startQuest({
    id: "lera",
    minute: QUEST_END_MINUTE - 0.5,
    cargo: 1,
  });
  expect(option(tooLate, "text").disabledReason).toBeTruthy();
  expect(choose(tooLate, "map").exit).toBe("map");

  const lastMinute = startQuest({
    id: "lera",
    minute: QUEST_END_MINUTE - 1,
    cargo: 1,
  });
  const timeEnded = choose(lastMinute, "text");
  expect(timeEnded).toMatchObject({
    minute: QUEST_END_MINUTE,
    cargo: 1,
    delivered: 0,
  });
  expectExitAction(timeEnded, "results");
});

test("Павел: после доставки можно спуститься во двор и купить подарок перед итогами", () => {
  const door = reachRecipient(
    startQuest({
      id: "pavel",
      minute: QUEST_END_MINUTE - 7,
      cargo: 1,
      lastDelivery: true,
    }),
  );
  expect(questView(door).art).toBe("pavel-door");
  expect(questView(door).actions.map(({ id }) => id)).toEqual(["give"]);
  const landing = choose(door, "give");
  expect(questView(landing)).toMatchObject({
    art: "pavel-delivered",
    text: "Павел Ильич: «Спасибо, выручили. Вась, теперь можно инспектировать».",
    actions: [{ id: "descend", label: "Спуститься" }],
  });
  expect(landing).toMatchObject({
    minute: QUEST_END_MINUTE - 5,
    cargo: 0,
    delivered: 1,
    exit: null,
  });
  const yard = choose(landing, "descend");
  expect(yard).toMatchObject({
    minute: landing.minute,
    cargo: 0,
    delivered: 1,
    exit: null,
  });
  expect(questView(yard)).toMatchObject({
    art: "pavel-yard",
    actions: [
      { id: "treat", label: "Сходить за вкусняшкой для котика", minutes: 5 },
      { id: "results", label: "Закончить" },
    ],
  });
  expect(choose(yard, "results")).toMatchObject({
    exit: "results",
    minute: landing.minute,
  });
  const store = choose(yard, "treat");
  expect(store).toMatchObject({
    minute: QUEST_END_MINUTE,
    cargo: 0,
    delivered: 1,
  });
  expect(questView(store)).toMatchObject({
    art: "pavel-store",
    text: "Вы оплачиваете покупку картой Апельсин с кешбеком в Пятерочке",
  });
  expect(chooseQuestAction(store, "treat", yard.revision)).toBe(store);
  const gift = choose(store, "next");
  expect(questView(gift)).toMatchObject({
    art: "pavel-gift",
    text: "Павел Ильич: «Ого, вот это спасибо! Слышал, Вась? Тебе».",
  });
  expectExitAction(gift, "results");
  expect(choose(gift, "results").exit).toBe("results");

  const regularDoor = reachRecipient(
    startQuest({
      id: "pavel",
      minute: afternoon,
      cargo: 1,
    }),
  );
  const regularYard = choose(choose(regularDoor, "give"), "descend");
  expect(option(regularYard, "map").label).toBe("Закончить");
  const finished = choose(regularYard, "map");
  expect(finished).toMatchObject({ exit: "map", minute: regularYard.minute });
  expect(questView(reopenQuest(finished)).text).toBe("Заказ выполнен.");
  const regularGift = choose(choose(regularYard, "treat"), "next");
  expectExitAction(regularGift, "map");
});

test("Тамара: после доставки идут реплика из комнаты, приглашение и отдельное прощание", () => {
  const start = reachRecipient(
    startQuest({ id: "tamara", minute: afternoon, cargo: 1 }),
  );
  expect(questView(start).art).toBe("tamara-door");
  const handoff = choose(start, "give");
  expect(questView(handoff)).toMatchObject({
    art: "tamara-delivered",
    text: "Из комнаты: «Том, ты хоть узнала, человек обедал?»",
    actions: [{ id: "next", label: "Ну всё, мне пора" }],
  });
  expect(handoff).toMatchObject({
    minute: afternoon + 2,
    cargo: 0,
    delivered: 1,
  });
  const offer = choose(handoff, "next");
  expect(offer.minute).toBe(handoff.minute);
  expect(questView(offer)).toMatchObject({
    art: "tamara-offer",
    text: "Тамара: «Папа сорок лет был поваром. У него это вместо приветствия. Может, хотя бы чай попьёте?»",
    actions: [
      { id: "tea", label: "Остаться на чай", minutes: 10 },
      { id: "decline", label: "Нет спасибо, нужно ехать" },
    ],
  });
  const tea = choose(offer, "tea");
  expect(tea).toMatchObject({ minute: afternoon + 12, cargo: 0, delivered: 1 });
  expect(questView(tea)).toMatchObject({
    art: "tamara-tea",
    text: "Отец: «Спасибо что посидел с нами, было приятно пообщаться».",
  });
  expectExitAction(tea, "map");
  const farewell = choose(offer, "decline");
  expect(farewell).toMatchObject({
    phase: "tamara-farewell",
    minute: afternoon + 2,
    delivered: 1,
  });
  expect(questView(farewell).art).toBe("tamara-offer");
  expectExitAction(farewell, "map");

  const late = reachRecipient(
    startQuest({
      id: "tamara",
      minute: QUEST_END_MINUTE - 10,
      cargo: 1,
    }),
  );
  const lateOffer = choose(choose(late, "give"), "next");
  expect(option(lateOffer, "tea").disabledReason).toBeTruthy();
  expect(chooseQuestAction(lateOffer, "tea", lateOffer.revision)).toBe(
    lateOffer,
  );
  const lateFarewell = choose(lateOffer, "decline");
  expectExitAction(lateFarewell, "map");
  expect(choose(lateFarewell, "map")).toMatchObject({
    exit: "map",
    minute: QUEST_END_MINUTE - 8,
    delivered: 1,
  });

  const lastStop = reachRecipient(
    startQuest({
      id: "tamara",
      minute: afternoon,
      cargo: 1,
      lastDelivery: true,
    }),
  );
  const lastFarewell = choose(
    choose(choose(lastStop, "give"), "next"),
    "decline",
  );
  expectExitAction(lastFarewell, "results");
});

test("Двор и закрытая дверь: подъём и звонок соблюдают конец смены", () => {
  for (const id of ["oksana", "tamara", "pavel"] as const) {
    const yard = startQuest({ id, minute: afternoon, cargo: 1 });
    expect(option(yard, "map").label).toBe("Вернуться на карту");
    const left = choose(yard, "map");
    expect(left).toMatchObject({ exit: "map", minute: afternoon, cargo: 1 });
    const reopened = reopenQuest(left);
    expect(questView(reopened).art).toBe("parked-yard");
    expect(questView(reopened).actions.map(({ id }) => id)).toEqual([
      "climb",
      "map",
    ]);

    const empty = startQuest({ id, minute: afternoon, cargo: 0 });
    expect(questView(empty).art).toBe("empty");
    expect(questView(empty).actions.map(({ label }) => label)).toEqual([
      "На карту",
    ]);

    const done = startQuest({
      id,
      minute: afternoon,
      cargo: 1,
      delivered: id === "oksana" ? 2 : 1,
    });
    expect(questView(done).text).toBe("Заказ выполнен.");
    expectExitAction(done, "map");

    const late = startQuest({ id, minute: QUEST_END_MINUTE - 2, cargo: 1 });
    const ring = reachRecipient(late);
    expectExitAction(ring, "results");
    expect(choose(ring, "results").exit).toBe("results");

    const lastMinute = startQuest({
      id,
      minute: QUEST_END_MINUTE - 1,
      cargo: 1,
    });
    const timeEnded = choose(lastMinute, "climb");
    expect(timeEnded).toMatchObject({
      minute: QUEST_END_MINUTE,
      cargo: 1,
      delivered: 0,
    });
    expectExitAction(timeEnded, "results");

    const tooLate = startQuest({
      id,
      minute: QUEST_END_MINUTE - 0.5,
      cargo: 1,
    });
    expect(option(tooLate, "climb").disabledReason).toBeTruthy();
    expect(chooseQuestAction(tooLate, "climb", tooLate.revision)).toBe(tooLate);
    expect(choose(tooLate, "map")).toMatchObject({
      exit: "map",
      cargo: 1,
      minute: tooLate.minute,
    });

    const stairwell = startQuest({
      id,
      minute: QUEST_END_MINUTE - 1.5,
      cargo: 1,
    });
    const landing = choose(stairwell, "climb");
    expect(option(landing, "ring").disabledReason).toBeTruthy();
    expect(option(landing, "map").label).toBe("На карту");
    expect(choose(landing, "map")).toMatchObject({
      exit: "map",
      cargo: 1,
      minute: landing.minute,
    });
  }
});
