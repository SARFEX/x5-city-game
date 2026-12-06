import { shiftEnd } from "./shift.ts";

export const RUSLAN_TRIGGER_PROGRESS = 0.8;
export const QUEST_END_MINUTE = shiftEnd;

const oksanaOpensAt = 17 * 60;
const ruslanDelay = 7;
const deadlineTolerance = 1e-8;

export type QuestId = "ruslan" | "oksana" | "lera" | "tamara" | "pavel";

export type QuestArt =
  | "empty"
  | "parked-yard"
  | "ruslan-road"
  | "ruslan-door"
  | "ruslan-thanks"
  | "ruslan-queue"
  | "ruslan-cleared"
  | "oksana-yard"
  | "oksana-closed"
  | "oksana-door"
  | "oksana-door-pair"
  | "oksana-farewell-one"
  | "oksana-farewell-two"
  | "lera-closed"
  | "lera-door"
  | "lera-delivered"
  | "tamara-closed"
  | "tamara-door"
  | "tamara-delivered"
  | "tamara-offer"
  | "tamara-tea"
  | "pavel-closed"
  | "pavel-door"
  | "pavel-delivered"
  | "pavel-yard"
  | "pavel-store"
  | "pavel-gift";

type QuestPhase =
  | "empty"
  | "closed"
  | "done"
  | "parked-yard"
  | "resident-closed"
  | "ruslan-road"
  | "ruslan-door"
  | "ruslan-thanks"
  | "ruslan-queue"
  | "ruslan-cleared"
  | "ruslan-shift-ended"
  | "oksana-early"
  | "oksana-door"
  | "oksana-partial"
  | "oksana-delivered"
  | "lera-closed"
  | "lera-door"
  | "lera-delivered"
  | "tamara-door"
  | "tamara-delivered"
  | "tamara-offer"
  | "tamara-farewell"
  | "tamara-tea"
  | "pavel-door"
  | "pavel-delivered"
  | "pavel-yard"
  | "pavel-store"
  | "pavel-gift";

type QuestActionId =
  | "walk"
  | "drive"
  | "climb"
  | "descend"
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
  | "decline"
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
  readonly ringAttempts: number;
  readonly knockAttempts: number;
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
  readonly topMessage?: string;
  readonly actions: readonly QuestAction[];
}

const residents = {
  ruslan: { title: "Руслан", art: "ruslan-door" },
  oksana: { title: "Оксана", art: "oksana-door" },
  lera: { title: "Лера", art: "lera-door" },
  tamara: { title: "Тамара", art: "tamara-door" },
  pavel: { title: "Павел Ильич", art: "pavel-door" },
} as const;

const apartmentEntrances: Partial<
  Record<QuestId, { art: QuestArt; afterRing: QuestPhase }>
> = {
  oksana: { art: "oksana-closed", afterRing: "oksana-door" },
  tamara: { art: "tamara-closed", afterRing: "tamara-door" },
  pavel: { art: "pavel-closed", afterRing: "pavel-door" },
};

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
      return state.minute < oksanaOpensAt ? "oksana-early" : "parked-yard";
    case "lera":
      return "lera-closed";
    case "tamara":
    case "pavel":
      return "parked-yard";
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
    ringAttempts: 0,
    knockAttempts: 0,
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
const climb = { id: "climb", label: "Подняться", minutes: 1 } as const;
const doorbell = { id: "ring", label: "Позвонить", minutes: 1 } as const;
const ringLabels = ["Позвонить", "Позвонить ещё", "Позвонить снова"];
const knockLabels = ["Постучать", "Постучать ещё", "Постучать снова"];

function useTime(state: QuestState, minutes: number) {
  return Math.min(shiftEnd, state.minute + minutes);
}

function fitsShift(state: QuestState, minutes: number) {
  return state.minute + minutes <= shiftEnd + deadlineTolerance;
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
    actions: state.exit
      ? []
      : actions.map((action) =>
          action.minutes && !fitsShift(state, action.minutes)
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
    case "parked-yard":
      return render(state, "parked-yard", "", climb, {
        ...map,
        label: "Вернуться на карту",
      });
    case "resident-closed":
      return render(
        state,
        apartmentEntrances[state.id]?.art ?? residents[state.id].art,
        "",
        doorbell,
        ...(fitsShift(state, doorbell.minutes) ? [] : [map]),
      );
    case "ruslan-road":
      return {
        ...render(
          state,
          "ruslan-road",
          "",
          { id: "walk", label: "Припарковаться и донести", minutes: 5 },
          { id: "drive", label: "Подъехать с другого входа", minutes: 2 },
          map,
        ),
        topMessage:
          "Да, во дворе дорогу укладывают. У нас и без этого двор всегда проблемный был :\\",
      };
    case "ruslan-door":
      return render(
        state,
        "ruslan-door",
        "Руслан освобождает место на тумбе. «Сюда, пожалуйста. Спасибо».",
        give,
      );
    case "ruslan-thanks":
      return render(
        state,
        "ruslan-thanks",
        "Руслан машет левой рукой. «Спасибо! Счастливо!»",
        state.ruslanRoute === "drive" ? map : exit,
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
    case "ruslan-shift-ended":
      return render(
        state,
        "ruslan-queue",
        "Смена закончилась, пока машины стояли.",
        results,
      );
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
            "oksana-door-pair",
            "Оксана улыбается, увидев две коробки. «Спасибо, вы как раз вовремя!»",
            { id: "give-two", label: "Передать обе коробки" },
          )
        : render(
            state,
            "oksana-door",
            "Оксана: «Спасибо, вы как раз вовремя!»",
            give,
          );
    case "oksana-partial":
      return render(
        state,
        "oksana-farewell-one",
        "1 из 2. Вторая коробка — в следующий визит.",
        map,
      );
    case "oksana-delivered":
      return render(
        state,
        state.handoffBoxes === 2
          ? "oksana-farewell-two"
          : "oksana-farewell-one",
        state.handoffBoxes === 2
          ? "Оксана улыбается. Обе коробки уже за её спиной. «Мы как раз стол накрываем. Хорошей дороги!»"
          : "За спиной Оксаны на скамье коробка. Она улыбается. «Спасибо вам! Счастливо!»",
        exit,
      );
    case "lera-closed":
      return render(
        state,
        "lera-closed",
        state.outcome ??
          "Лера просила написать по приезде. Домофон она не слышит.",
        {
          id: "ring",
          label: ringLabels[state.ringAttempts % ringLabels.length],
          minutes: 1,
        },
        {
          id: "knock",
          label: knockLabels[state.knockAttempts % knockLabels.length],
          minutes: 1,
        },
        { id: "text", label: "Написать сообщение", minutes: 1 },
        ...(fitsShift(state, 1) ? [] : [map]),
      );
    case "lera-door":
      return render(
        state,
        "lera-door",
        "«Я у двери, открывайте :)»\nЛера открывает, убирает телефон и освобождает руки.",
        { id: "greet", label: "Громко поздороваться и передать коробку" },
        { id: "silent", label: "Улыбнуться, кивнуть и передать коробку" },
      );
    case "lera-delivered":
      return render(
        state,
        "lera-delivered",
        state.outcome ?? "Коробка передана.",
        exit,
      );
    case "tamara-door":
      return render(
        state,
        "tamara-door",
        "Тамара придерживает дверь локтем и ставит горячую кружку на полку.",
        give,
      );
    case "tamara-delivered":
      return render(
        state,
        "tamara-delivered",
        "Из комнаты: «Том, ты хоть узнала, человек обедал?»",
        { id: "next", label: "Ну всё, мне пора" },
      );
    case "tamara-offer":
      return render(
        state,
        "tamara-offer",
        "Тамара: «Папа сорок лет был поваром. У него это вместо приветствия. Может, хотя бы чай попьёте?»",
        { id: "tea", label: "Остаться на чай", minutes: 10 },
        { id: "decline", label: "Нет спасибо, нужно ехать" },
      );
    case "tamara-farewell":
      return render(
        state,
        "tamara-offer",
        "Тамара: «Понимаю. Спасибо, что приехали. Хорошей дороги!»",
        exit,
      );
    case "tamara-tea":
      return render(
        state,
        "tamara-tea",
        "Отец: «Спасибо что посидел с нами, было приятно пообщаться».",
        exit,
      );
    case "pavel-door":
      return render(
        state,
        "pavel-door",
        "Павел Ильич протягивает Ваське ладонь. «Вась, рабочее место уступи. Расписываться всё равно мне».",
        give,
      );
    case "pavel-delivered":
      return render(
        state,
        "pavel-delivered",
        "Павел Ильич: «Спасибо, выручили. Вась, теперь можно инспектировать».",
        { id: "descend", label: "Спуститься" },
      );
    case "pavel-yard":
      return render(
        state,
        "pavel-yard",
        "",
        { id: "treat", label: "Сходить за вкусняшкой для котика", minutes: 5 },
        { ...exit, label: "Закончить" },
      );
    case "pavel-store":
      return render(
        state,
        "pavel-store",
        "Вы оплачиваете покупку картой Апельсин с кешбеком в Пятерочке",
        next,
      );
    case "pavel-gift":
      return render(
        state,
        "pavel-gift",
        "Павел Ильич: «Ого, вот это спасибо! Слышал, Вась? Тебе».",
        exit,
      );
  }
}

function leave(state: QuestState): QuestState {
  return {
    ...state,
    exit: shouldShowResults(state) ? "results" : "map",
  };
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
      return { ...delivery, phase: "ruslan-thanks" };
    case "oksana":
      return { ...delivery, phase: "oksana-delivered" };
    case "tamara":
      return { ...delivery, phase: "tamara-delivered" };
    case "pavel":
      return { ...delivery, phase: "pavel-delivered" };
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
      if (state.phase === "ruslan-thanks") {
        return state.ruslanRoute === "drive"
          ? { ...updated, phase: "ruslan-queue" }
          : leave({ ...updated, parking: "home" });
      }
      return leave(updated);
    case "walk":
    case "drive":
      return { ...updated, ruslanRoute: action.id, phase: "ruslan-door" };
    case "climb":
      return {
        ...updated,
        phase: isClosed(updated.minute) ? "closed" : "resident-closed",
      };
    case "descend":
      return { ...updated, phase: "pavel-yard" };
    case "give":
      return giveOne(updated);
    case "give-two":
      return {
        ...handoff(updated, 2),
        phase: "oksana-delivered",
        bonus: updated.eligibleOksanaBonus ? 1 : 0,
      };
    case "wait":
      return { ...updated, minute: oksanaOpensAt, phase: "parked-yard" };
    case "ring":
    case "knock": {
      const apartment = apartmentEntrances[state.id];
      if (apartment) {
        return {
          ...updated,
          phase: isClosed(updated.minute) ? "closed" : apartment.afterRing,
        };
      }
      return {
        ...updated,
        phase: isClosed(updated.minute) ? "closed" : "lera-closed",
        ringAttempts: state.ringAttempts + (action.id === "ring" ? 1 : 0),
        knockAttempts: state.knockAttempts + (action.id === "knock" ? 1 : 0),
        outcome: action.id === "ring" ? "Дверь не открылась." : "Ответа нет.",
      };
    }
    case "text":
      return {
        ...updated,
        phase: isClosed(updated.minute) ? "closed" : "lera-door",
        outcome: undefined,
      };
    case "greet":
    case "silent":
      return {
        ...handoff(updated, 1),
        phase: "lera-delivered",
        outcome:
          action.id === "greet"
            ? "Доставщик громко говорит: «Здравствуйте, Лера!»\nЛера подхватывает коробку, кивает и улыбается."
            : "Доставщик улыбается, кивает и протягивает коробку. Лера принимает её обеими руками.",
      };
    case "queue": {
      const cleared = fitsShift(updated, ruslanDelay);
      return {
        ...updated,
        minute: useTime(updated, ruslanDelay),
        parking: "home",
        phase: cleared ? "ruslan-cleared" : "ruslan-shift-ended",
        outcome: cleared ? "Потеряно 7 минут." : "Смена закончилась в очереди.",
      };
    }
    case "tea":
      return { ...updated, phase: "tamara-tea", outcome: "Остались на чай." };
    case "decline":
      return { ...updated, phase: "tamara-farewell" };
    case "treat":
      return {
        ...updated,
        phase: "pavel-store",
        outcome: "Покупка оплачена.",
      };
    case "next":
      return state.phase === "tamara-delivered"
        ? { ...updated, phase: "tamara-offer" }
        : {
            ...updated,
            phase: "pavel-gift",
            outcome: "Подарок для Васьки.",
          };
  }
}
