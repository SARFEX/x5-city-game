import { expect, test } from "@playwright/test";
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

const afternoon = 17 * 60 + 10;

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

test("Руслан: объезд показывает две минуты, очередь появляется только после передачи", () => {
  expect(RUSLAN_TRIGGER_PROGRESS).toBe(0.8);
  expect(questTriggerProgress("ruslan", 0)).toBe(0.8);
  expect(questTriggerProgress("ruslan", 1)).toBe(1);
  expect(questTriggerProgress("lera", 0)).toBe(1);
  const start = startQuest({ id: "ruslan", minute: afternoon, cargo: 2 });
  expect(start.parking).toBe("approach");
  expect(option(start, "walk").minutes).toBe(5);
  expect(option(start, "drive").minutes).toBe(2);
  expect(questView(start).text).not.toMatch(/7 минут|в очереди/);
  expect(questView(start).actions.map(({ id }) => id)).not.toContain("queue");

  const door = choose(start, "drive");
  expect(questView(door).art).toBe("ruslan-door");
  expect(door).toMatchObject({ minute: afternoon + 2, cargo: 2, delivered: 0 });

  const queue = choose(door, "give");
  expect(questView(queue).art).toBe("ruslan-queue");
  expect(queue).toMatchObject({
    minute: afternoon + 2,
    cargo: 1,
    delivered: 1,
  });
  expect(chooseQuestAction(queue, "give", door.revision)).toBe(queue);

  const cleared = choose(queue, "queue");
  expect(questView(cleared).art).toBe("ruslan-cleared");
  expect(cleared).toMatchObject({
    minute: afternoon + 9,
    cargo: 1,
    delivered: 1,
    parking: "home",
  });
  expect(chooseQuestAction(cleared, "queue", queue.revision)).toBe(cleared);

  const deliveredOnFoot = choose(choose(start, "walk"), "give");
  expect(deliveredOnFoot).toMatchObject({
    minute: afternoon + 5,
    cargo: 1,
    delivered: 1,
    parking: cleared.parking,
  });
  expect(questView(deliveredOnFoot).art).not.toBe("ruslan-queue");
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
  const queue = choose(choose(late, "drive"), "give");
  const cleared = choose(queue, "queue");
  expect(cleared).toMatchObject({
    minute: QUEST_END_MINUTE,
    delivered: 1,
    parking: "home",
  });
  expect(choose(cleared, "results").exit).toBe("results");
});

test("Оксана: обе коробки при первом своевременном приезде дают балл один раз", () => {
  const first = startQuest({
    id: "oksana",
    minute: 17 * 60,
    cargo: 2,
    firstVisit: true,
  });
  expect(questView(first).art).toBe("oksana-door");
  expect(questView(first).actions.map(({ id }) => id)).not.toContain("give");
  const done = choose(first, "give-two");
  expect(questView(done).parcelsOnBench).toBe(2);
  expect(done).toMatchObject({
    minute: 17 * 60,
    cargo: 0,
    delivered: 2,
    bonus: 1,
  });
  expect(chooseQuestAction(done, "give-two", first.revision)).toBe(done);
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
  const open = choose(first, "wait");
  expect(choose(open, "give-two")).toMatchObject({
    minute: 17 * 60,
    cargo: 0,
    delivered: 2,
    bonus: 0,
  });
});

test("Оксана: частичную передачу можно закончить только при новом визите", () => {
  const first = startQuest({ id: "oksana", minute: afternoon, cargo: 1 });
  const delivered = choose(first, "give");
  expect(delivered).toMatchObject({
    minute: afternoon,
    cargo: 0,
    delivered: 1,
    servedVisit: true,
    bonus: 0,
  });
  const reopened = reopenQuest(choose(delivered, "map"));
  expect(questView(reopened).text).toMatch(/1 из 2|следующ/);
  expect(questView(reopened).actions.map(({ id }) => id)).not.toContain("give");

  const returned = startQuest({
    id: "oksana",
    minute: afternoon + 15,
    cargo: 2,
    delivered: 1,
    firstVisit: false,
  });
  expect(questView(returned).actions.map(({ id }) => id)).not.toContain(
    "give-two",
  );
  expect(choose(returned, "give")).toMatchObject({
    cargo: 1,
    delivered: 2,
    bonus: 0,
  });
});

test("Лера: звонок и стук стоят минуту, сообщение открывает два варианта передачи", () => {
  const closed = startQuest({ id: "lera", minute: afternoon, cargo: 1 });
  expect(option(closed, "ring").minutes).toBe(1);
  expect(option(closed, "knock").minutes).toBe(1);
  const rung = choose(closed, "ring");
  const knocked = choose(rung, "knock");
  expect(questView(knocked).art).toBe("lera-closed");
  expect(knocked.minute).toBe(afternoon + 2);
  expect(chooseQuestAction(knocked, "knock", rung.revision)).toBe(knocked);
  const open = choose(knocked, "text");
  expect(open.minute).toBe(afternoon + 2);
  expect(questView(open).art).toBe("lera-door");
  expect(questView(open).actions.map(({ id }) => id)).toEqual([
    "greet",
    "silent",
  ]);
  for (const id of ["greet", "silent"]) {
    expect(option(open, id).minutes ?? 0).toBe(0);
    expect(choose(open, id)).toMatchObject({
      minute: afternoon + 2,
      cargo: 0,
      delivered: 1,
    });
  }
});

test("Павел: подарок предлагается после последней передачи, покупка учитывается один раз", () => {
  const door = startQuest({
    id: "pavel",
    minute: QUEST_END_MINUTE - 5,
    cargo: 1,
    lastDelivery: true,
  });
  expect(questView(door).actions.map(({ id }) => id)).not.toContain("treat");
  const landing = choose(door, "give");
  expect(landing).toMatchObject({
    minute: QUEST_END_MINUTE - 5,
    cargo: 0,
    delivered: 1,
    exit: null,
  });
  expect(choose(landing, "results").exit).toBe("results");
  expect(option(landing, "treat").minutes).toBe(5);
  const store = choose(landing, "treat");
  expect(store).toMatchObject({
    minute: QUEST_END_MINUTE,
    cargo: 0,
    delivered: 1,
  });
  expect(questView(store).art).toBe("pavel-store");
  expect(chooseQuestAction(store, "treat", landing.revision)).toBe(store);
  const gift = choose(store, "next");
  expect(choose(gift, "results").exit).toBe("results");
});

test("Тамара: чай стоит десять минут, при нехватке времени остаётся выход после передачи", () => {
  const start = startQuest({ id: "tamara", minute: afternoon, cargo: 1 });
  const handoff = choose(start, "give");
  expect(handoff).toMatchObject({ minute: afternoon, cargo: 0, delivered: 1 });
  expect(option(handoff, "tea").minutes).toBe(10);
  const tea = choose(handoff, "tea");
  expect(tea).toMatchObject({ minute: afternoon + 10, cargo: 0, delivered: 1 });
  expect(questView(tea).art).toBe("tamara-tea");

  const late = startQuest({
    id: "tamara",
    minute: QUEST_END_MINUTE - 9,
    cargo: 1,
  });
  const lateHandoff = choose(late, "give");
  expect(option(lateHandoff, "tea").disabledReason).toBeTruthy();
  expect(chooseQuestAction(lateHandoff, "tea", lateHandoff.revision)).toBe(
    lateHandoff,
  );
  expect(choose(lateHandoff, "map")).toMatchObject({
    exit: "map",
    minute: QUEST_END_MINUTE - 9,
    delivered: 1,
  });
});
