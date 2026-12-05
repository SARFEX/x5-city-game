import { shiftEnd } from "./shift.ts";

export const RUSLAN_TRIGGER_PROGRESS = 0.8;
export const QUEST_END_MINUTE = shiftEnd;

const oksanaOpensAt = 17 * 60;
const ruslanDelay = 7;
const deadlineTolerance = 1e-8;

export type QuestId = "ruslan" | "oksana" | "lera" | "tamara" | "pavel";

export type QuestArt =
  | "empty"
  | "ruslan-road"
  | "ruslan-door"
  | "ruslan-queue"
  | "ruslan-cleared"
  | "oksana-yard"
  | "oksana-door"
  | "lera-closed"
  | "lera-door"
  | "tamara-door"
  | "tamara-tea"
  | "pavel-door"
  | "pavel-delivered"
  | "pavel-store"
  | "pavel-gift";

type QuestPhase =
  | "empty"
  | "closed"
  | "done"
  | "ruslan-road"
  | "ruslan-door"
  | "ruslan-queue"
  | "ruslan-cleared"
  | "ruslan-delivered"
  | "oksana-early"
  | "oksana-door"
  | "oksana-partial"
  | "oksana-delivered"
  | "lera-closed"
  | "lera-door"
  | "tamara-door"
  | "tamara-offer"
  | "tamara-tea"
  | "pavel-door"
  | "pavel-offer"
  | "pavel-store"
  | "pavel-gift";

type QuestActionId =
  | "walk"
  | "drive"
  | "give"
  | "give-two"
  | "wait"
  | "ring"
  | "knock"
  | "text"
  | "greet"
  | "silent"
  | "queue"
  | "tea"
  | "treat"
  | "next"
  | "map"
  | "results";

export interface QuestInput {
  id: QuestId;
  minute: number;
  cargo: 0 | 1 | 2;
  delivered?: number;
  firstVisit?: boolean;
  lastDelivery?: boolean;
  servedVisit?: boolean;
}

export interface QuestState {
  readonly id: QuestId;
  readonly minute: number;
  readonly cargo: QuestInput["cargo"];
  readonly delivered: number;
  readonly bonus: number;
  readonly phase: QuestPhase;
  readonly revision: number;
  readonly exit: "map" | "results" | null;
  readonly parking: "approach" | "home";
  readonly servedVisit: boolean;
  readonly lastDelivery: boolean;
  readonly eligibleOksanaBonus: boolean;
  readonly ruslanRoute?: "walk" | "drive";
  readonly handoffBoxes?: 1 | 2;
  readonly outcome?: string;
}

export interface QuestAction {
  readonly id: QuestActionId;
  readonly label: string;
  readonly minutes?: number;
  readonly disabledReason?: string;
}

export interface QuestView {
  readonly title: string;
  readonly art: QuestArt;
  readonly text: string;
  readonly parcelsOnBench?: 1 | 2;
  readonly actions: readonly QuestAction[];
}

const residents = {
  ruslan: { title: "Руслан", art: "ruslan-door" },
  oksana: { title: "Оксана", art: "oksana-door" },
  lera: { title: "Лера", art: "lera-door" },
  tamara: { title: "Тамара", art: "tamara-door" },
  pavel: { title: "Павел Ильич", art: "pavel-door" },
} as const;

function orderSize(id: QuestId) {
  return id === "oksana" ? 2 : 1;
}

export function questTriggerProgress(id: QuestId, delivered: number) {
  return id === "ruslan" && delivered === 0 ? RUSLAN_TRIGGER_PROGRESS : 1;
}

function isClosed(minute: number) {
  return minute >= shiftEnd - deadlineTolerance;
}

function shouldShowResults(state: QuestState) {
  return (
    isClosed(state.minute) ||
    (state.lastDelivery && state.delivered === orderSize(state.id))
  );
}

function entrance(state: QuestState): QuestPhase {
  if (isClosed(state.minute)) return "closed";
  if (state.delivered === orderSize(state.id)) return "done";
  if (state.id === "oksana" && state.servedVisit) return "oksana-partial";
  if (!state.cargo) return "empty";
  switch (state.id) {
    case "ruslan":
      return "ruslan-road";
    case "oksana":
      return state.minute < oksanaOpensAt ? "oksana-early" : "oksana-door";
    case "lera":
      return "lera-closed";
    case "tamara":
      return "tamara-door";
    case "pavel":
      return "pavel-door";
  }
}

/** Starts a new visit. Resume the same visit with reopenQuest. */
export function startQuest(input: QuestInput): QuestState {
  const delivered = input.delivered ?? 0;
  const state: QuestState = {
    id: input.id,
    minute: input.minute,
    cargo: input.cargo,
    delivered,
    bonus: 0,
    phase: "closed",
    revision: 0,
    exit: null,
    parking: input.id === "ruslan" && delivered === 0 ? "approach" : "home",
    servedVisit: input.servedVisit ?? false,
    lastDelivery: input.lastDelivery ?? false,
    eligibleOksanaBonus:
      input.id === "oksana" &&
      input.firstVisit !== false &&
      input.minute >= oksanaOpensAt &&
      delivered === 0 &&
      input.cargo === 2,
  };
  return { ...state, phase: entrance(state) };
}

/** Returning to a scene on the same parking spot preserves visit progress. */
export function reopenQuest(state: QuestState): QuestState {
  if (state.exit !== "map") return state;
  let phase = state.phase;
  if (state.servedVisit) {
    phase = state.delivered === orderSize(state.id) ? "done" : "oksana-partial";
  }
  return { ...state, phase, exit: null, revision: state.revision + 1 };
}

const map: QuestAction = { id: "map", label: "На карту" };
const give: QuestAction = { id: "give", label: "Передать коробку" };
const next: QuestAction = { id: "next", label: "Дальше" };
const results: QuestAction = { id: "results", label: "К итогам" };

function useTime(state: QuestState, minutes: number) {
  return Math.min(shiftEnd, state.minute + minutes);
}

function render(
  state: QuestState,
  art: QuestArt,
  text: string,
  ...actions: QuestAction[]
): QuestView {
  return {
    title: residents[state.id].title,
    art,
    text,
    parcelsOnBench: art === "oksana-door" ? state.handoffBoxes : undefined,
    actions: state.exit
      ? []
      : actions.map((action) =>
          action.minutes &&
          state.minute + action.minutes > shiftEnd + deadlineTolerance
            ? { ...action, disabledReason: "Действие закончится после смены" }
            : action,
        ),
  };
}

export function questView(state: QuestState): QuestView {
  const exit = shouldShowResults(state) ? results : map;
  switch (state.phase) {
    case "empty":
      return render(state, "empty", "В кузове нет коробок.", map);
    case "closed":
      return render(
        state,
        residents[state.id].art,
        "Смена закончилась.",
        results,
      );
    case "done":
      return render(state, residents[state.id].art, "Заказ выполнен.", exit);
    case "ruslan-road":
      return render(
        state,
        "ruslan-road",
        "Руслан: «Да, там дорогу укладывают. У нас и без этого двор всегда проблемный был :\\»",
        { id: "walk", label: "Припарковаться и донести", minutes: 5 },
        { id: "drive", label: "Подъехать с другого входа", minutes: 2 },
        map,
      );
    case "ruslan-door":
      return render(
        state,
        "ruslan-door",
        "Руслан освобождает место на тумбе. «Сюда, пожалуйста. Спасибо».",
        give,
      );
    case "ruslan-queue":
      return render(state, "ruslan-queue", "У выезда всё встало.", {
        id: "queue",
        label: "Дальше",
      });
    case "ruslan-cleared":
      return render(
        state,
        "ruslan-cleared",
        "Машины тронулись. Потеряно 7 минут.",
        exit,
      );
    case "ruslan-delivered":
      return render(state, "ruslan-door", "Коробка передана.", exit);
    case "oksana-early":
      return render(
        state,
        "oksana-yard",
        "Оксана принимает с 17:00.",
        {
          id: "wait",
          label: "Дождаться 17:00",
          minutes: oksanaOpensAt - state.minute,
        },
        map,
      );
    case "oksana-door":
      return state.cargo === 2 && state.delivered === 0
        ? render(
            state,
            "oksana-door",
            "Оксана сдвигает кроссовки под скамью. «Вот сюда. Как раз обе встанут».",
            { id: "give-two", label: "Передать обе коробки" },
            map,
          )
        : render(
            state,
            "oksana-door",
            "Оксана: «Сюда, пожалуйста».",
            give,
            map,
          );
    case "oksana-partial":
      return render(
        state,
        "oksana-door",
        "1 из 2. Вторая коробка — в следующий визит.",
        map,
      );
    case "oksana-delivered":
      return render(
        state,
        "oksana-door",
        state.handoffBoxes === 2
          ? "Оксана придерживает вторую коробку и улыбается в сторону кухни. «Мы как раз стол накрываем. Спасибо»."
          : "Оксана: «Спасибо. Теперь обе на месте».",
        exit,
      );
    case "lera-closed":
      return render(
        state,
        "lera-closed",
        state.outcome ??
          "Лера просила написать по приезде. Домофон она не слышит.",
        { id: "ring", label: "Позвонить", minutes: 1 },
        { id: "knock", label: "Постучать", minutes: 1 },
        { id: "text", label: "Написать" },
        map,
      );
    case "lera-door":
      return render(
        state,
        "lera-door",
        state.servedVisit
          ? (state.outcome ?? "Коробка передана.")
          : "«Я у двери, открывайте :)»\nЛера открывает, убирает телефон и освобождает руки.",
        { id: "greet", label: "Поздороваться и передать коробку" },
        { id: "silent", label: "Молча протянуть коробку" },
      );
    case "tamara-door":
      return render(
        state,
        "tamara-door",
        "Тамара придерживает дверь локтем и ставит горячую кружку на полку.",
        give,
        map,
      );
    case "tamara-offer":
      return render(
        state,
        "tamara-door",
        "Из комнаты: «Том, ты хоть узнала, человек обедал?»\nТамара: «Папа сорок лет был поваром. У него это вместо „здравствуйте“. Может, хотя бы чай попьёте?»",
        { id: "tea", label: "Остаться на чай", minutes: 10 },
        { ...exit, label: "Спасибо, мне пора" },
      );
    case "tamara-tea":
      return render(
        state,
        "tamara-tea",
        "Отец: «В столовой я всем первым разливал. А свой всегда пил уже холодный».",
        exit,
      );
    case "pavel-door":
      return render(
        state,
        "pavel-door",
        "Павел Ильич протягивает Ваське ладонь. «Вась, рабочее место уступи. Расписываться всё равно мне».",
        give,
        map,
      );
    case "pavel-offer":
      return render(
        state,
        "pavel-delivered",
        "С лестницы слышно, как Павел Ильич говорит коту: «Да проверили мы. Хорошие люди».",
        { id: "treat", label: "Сходить за Dreamies", minutes: 5 },
        exit,
      );
    case "pavel-store":
      return render(state, "pavel-store", "Dreamies для Васьки.", next);
    case "pavel-gift":
      return render(
        state,
        "pavel-gift",
        "Доставщик протягивает пачку. «Это Ваське».\nПавел Ильич: «Слышал, Вась? Тебе».",
        exit,
      );
  }
}

function leave(state: QuestState): QuestState {
  return { ...state, exit: shouldShowResults(state) ? "results" : "map" };
}

function handoff(state: QuestState, boxes: 1 | 2): QuestState {
  return {
    ...state,
    cargo: state.cargo === 2 && boxes === 1 ? 1 : 0,
    delivered: state.delivered + boxes,
    servedVisit: true,
    handoffBoxes: boxes,
    outcome: boxes === 2 ? "Переданы обе коробки." : "Коробка передана.",
  };
}

function giveOne(state: QuestState): QuestState {
  const delivery = handoff(state, 1);
  switch (state.id) {
    case "ruslan":
      return state.ruslanRoute === "drive"
        ? { ...delivery, phase: "ruslan-queue" }
        : leave({ ...delivery, phase: "ruslan-delivered", parking: "home" });
    case "oksana":
      return {
        ...delivery,
        phase: delivery.delivered === 2 ? "oksana-delivered" : "oksana-partial",
      };
    case "tamara":
      return { ...delivery, phase: "tamara-offer" };
    case "pavel":
      return { ...delivery, phase: "pavel-offer" };
    case "lera":
      return state;
  }
}

/** Applies only actions shown on the rendered revision. Transitions are pure. */
export function chooseQuestAction(
  state: QuestState,
  actionId: string,
  revision: number,
): QuestState {
  if (state.exit || revision !== state.revision) return state;
  const action = questView(state).actions.find(({ id }) => id === actionId);
  if (!action || action.disabledReason) return state;

  const updated: QuestState = {
    ...state,
    minute: useTime(state, action.minutes ?? 0),
    revision: state.revision + 1,
  };

  switch (action.id) {
    case "map":
    case "results":
      return leave(updated);
    case "walk":
    case "drive":
      return { ...updated, ruslanRoute: action.id, phase: "ruslan-door" };
    case "give":
      return giveOne(updated);
    case "give-two":
      return {
        ...handoff(updated, 2),
        phase: "oksana-delivered",
        bonus: updated.eligibleOksanaBonus ? 1 : 0,
      };
    case "wait":
      return { ...updated, minute: oksanaOpensAt, phase: "oksana-door" };
    case "ring":
    case "knock":
      return {
        ...updated,
        phase: isClosed(updated.minute) ? "closed" : "lera-closed",
        outcome: action.id === "ring" ? "Дверь не открылась." : "Ответа нет.",
      };
    case "text":
      return { ...updated, phase: "lera-door", outcome: undefined };
    case "greet":
    case "silent":
      return leave({
        ...handoff(updated, 1),
        outcome:
          action.id === "greet"
            ? "Доставщик: «Здравствуйте, Лера!»\nЛера подхватывает коробку. «Здравствуйте! Спасибо»."
            : "Доставщик улыбается и протягивает коробку. Лера берёт её обеими руками и кивает.",
      });
    case "queue":
      return {
        ...updated,
        minute: useTime(updated, ruslanDelay),
        parking: "home",
        phase: "ruslan-cleared",
        outcome: "Потеряно 7 минут.",
      };
    case "tea":
      return { ...updated, phase: "tamara-tea", outcome: "Остались на чай." };
    case "treat":
      return {
        ...updated,
        phase: "pavel-store",
        outcome: "Купили Dreamies для Васьки.",
      };
    case "next":
      return { ...updated, phase: "pavel-gift" };
  }
}
