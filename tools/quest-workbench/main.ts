import {
  chooseQuestAction,
  QUEST_END_MINUTE,
  type QuestId,
  type QuestInput,
  type QuestState,
  type QuestView,
  questView,
  RUSLAN_TRIGGER_PROGRESS,
  reopenQuest,
  startQuest,
} from "../../src/game/quests";

const startMinute = 15 * 60 + 40;
const evening = 17 * 60 + 10;

const people: Record<QuestId, { name: string; visit: string }> = {
  ruslan: { name: "Руслан", visit: "Ремонт во дворе" },
  oksana: { name: "Оксана", visit: "Две коробки" },
  lera: { name: "Лера", visit: "Закрытая дверь" },
  tamara: { name: "Тамара", visit: "Горячий чай" },
  pavel: { name: "Павел Ильич", visit: "Угощение для кота" },
};

const portraits = import.meta.glob<string>(
  "../../src/assets/quests/avatars/*.png",
  { eager: true, import: "default", query: "?url" },
);
const frames = import.meta.glob<string>(
  "../../src/assets/quests/frames/*.webp",
  { eager: true, import: "default", query: "?url" },
);
const descriptions: Record<string, string> = {
  empty: "Открытый пустой багажник бело-зелёного фургона",
  "lera-closed": "Закрытая дверь квартиры Леры на лестничной площадке",
  "lera-door": "Лера в футболке с ласточкой в дверях квартиры",
  "oksana-yard": "Двор с бельевыми верёвками",
  "oksana-door": "Оксана принимает коробку у двери своей квартиры",
  "oksana-door-pair":
    "Оксана принимает две коробки у двери. У скамьи стоят детские кроссовки",
  "oksana-farewell-one":
    "Оксана прощается у двери, на скамье стоит одна коробка",
  "oksana-farewell-two":
    "Оксана оглядывается на кухню, на скамье стоят две коробки",
  "pavel-door": "Павел Ильич и коричневый полосатый кот у табурета в прихожей",
  "pavel-delivered": "Коробка на табурете, кот стоит рядом с Павлом Ильичом",
  "pavel-gift": "Доставщик протягивает Павлу Ильичу пачку Dreamies для кота",
  "pavel-store":
    "Курьер оплачивает покупку через терминал на кассе «Пятёрочки»",
  "ruslan-road": "Фургон перед дорожным ограждением у двора красных домов",
  "ruslan-door": "Руслан в дверях квартиры, на его правой руке синий ортез",
  "ruslan-thanks":
    "Руслан машет левой рукой на прощание. Переданная коробка стоит на тумбе",
  "ruslan-queue": "Очередь автомобилей на выезде из двора",
  "ruslan-cleared": "Машины покидают выезд из двора",
  "tamara-door": "Тамара с чашкой чая придерживает дверь квартиры",
  "tamara-offer": "Тамара приглашает доставщика на чай после передачи коробки",
  "tamara-tea": "Тамара и её отец за столом на кухне",
};

function element<T extends HTMLElement>(id: string): T {
  const match = document.getElementById(id);
  if (!match) throw new Error(`Missing quest workbench element: ${id}`);
  return match as T;
}

const form = element<HTMLFormElement>("setup");
const presetSelect = element<HTMLSelectElement>("preset");
const arrivalField = element<HTMLInputElement>("arrival");
const cargoField = element<HTMLSelectElement>("cargo");
const deliveredField = element<HTMLInputElement>("delivered");
const firstVisitField = element<HTMLInputElement>("first-visit");
const servedVisitField = element<HTMLInputElement>("served-visit");
const lastDeliveryField = element<HTMLInputElement>("last-delivery");
const sceneTitle = element("scene-title");
const sceneText = element("scene-text");
const sceneMessage = element("scene-message");
const sceneMessagePortrait = element<HTMLImageElement>(
  "scene-message-portrait",
);
const sceneMessageSender = element("scene-message-sender");
const sceneMessageText = element("scene-message-text");
const sceneMedia = element("scene-media");
const sceneFrame = element("scene-frame");
const sceneImage = element<HTMLImageElement>("scene-image");
const sceneUnavailable = element("scene-unavailable");
const sceneActions = element("scene-actions");
const visitTools = element("visit-tools");
const reopenButton = element<HTMLButtonElement>("reopen");
const returnButton = element<HTMLButtonElement>("return-with-box");
const history = element<HTMLOListElement>("history");
const clock = element<HTMLTimeElement>("now");

interface Preset {
  key: string;
  label: string;
  input: QuestInput;
}

function requiredBoxes(id: QuestId) {
  return id === "oksana" ? 2 : 1;
}

function getPresets(id: QuestId): Preset[] {
  const isOksana = id === "oksana";
  const standard: QuestInput = {
    id,
    minute: isOksana ? evening : 16 * 60 + 20,
    cargo: isOksana ? 2 : 1,
    delivered: 0,
    firstVisit: true,
  };
  const presets: Preset[] = [
    {
      key: "standard",
      label: isOksana ? "Привезли обе коробки" : "Обычный визит",
      input: standard,
    },
    { key: "empty", label: "Пустой кузов", input: { ...standard, cargo: 0 } },
  ];
  if (isOksana) {
    presets.push(
      {
        key: "early",
        label: "Приехали до 17:00",
        input: { ...standard, minute: 16 * 60 + 45 },
      },
      {
        key: "early-return",
        label: "С парой после раннего визита",
        input: { ...standard, firstVisit: false },
      },
      {
        key: "single",
        label: "Привезли одну коробку",
        input: { ...standard, cargo: 1 },
      },
      {
        key: "second",
        label: "Вернулись со второй коробкой",
        input: { ...standard, cargo: 1, delivered: 1, firstVisit: false },
      },
      {
        key: "same-visit",
        label: "Открыли после первой передачи",
        input: { ...standard, cargo: 1, delivered: 1, servedVisit: true },
      },
    );
  }
  presets.push(
    {
      key: "last",
      label: "Последний заказ смены",
      input: { ...standard, lastDelivery: true },
    },
    {
      key: "late",
      label: "За минуту до закрытия",
      input: { ...standard, minute: 18 * 60 + 29 },
    },
    {
      key: "done",
      label: "Заказ уже выполнен",
      input: { ...standard, delivered: requiredBoxes(id), firstVisit: false },
    },
  );
  return presets;
}

function isQuestId(value: string | null): value is QuestId {
  return value !== null && Object.hasOwn(people, value);
}

function formatClock(minute: number) {
  const total = Math.round(minute * 60);
  const whole = [
    Math.floor(total / 3600),
    Math.floor(total / 60) % 60,
    total % 60,
  ];
  return whole.map((part) => String(part).padStart(2, "0")).join(":");
}

function parseClock(time: string) {
  const [hour, minute, seconds = 0] = time.split(":").map(Number);
  return hour * 60 + minute + seconds / 60;
}

const params = new URLSearchParams(location.search);
const requestedId = params.get("quest");
let activeId: QuestId = isQuestId(requestedId) ? requestedId : "ruslan";
let presets: Preset[] = [];
let state: QuestState;
const navigation = new Map<QuestId, HTMLButtonElement>();

function writeLocation() {
  const url = new URL(location.href);
  url.searchParams.set("quest", activeId);
  if (presetSelect.value) url.searchParams.set("case", presetSelect.value);
  else url.searchParams.delete("case");
  window.history.replaceState(null, "", url);
}

function fillFields(input: QuestInput) {
  arrivalField.setCustomValidity("");
  const time = formatClock(input.minute);
  arrivalField.value = time.endsWith(":00") ? time.slice(0, 5) : time;
  cargoField.value = String(input.cargo);
  deliveredField.max = String(requiredBoxes(input.id));
  deliveredField.value = String(input.delivered ?? 0);
  firstVisitField.checked = input.firstVisit ?? true;
  lastDeliveryField.checked = input.lastDelivery ?? false;
  servedVisitField.checked = input.servedVisit ?? false;
}

function readFields(): QuestInput {
  const value = cargoField.value;
  return {
    id: activeId,
    minute: parseClock(arrivalField.value),
    cargo: value === "2" ? 2 : value === "1" ? 1 : 0,
    delivered: deliveredField.valueAsNumber,
    firstVisit: firstVisitField.checked,
    lastDelivery: lastDeliveryField.checked,
    servedVisit: servedVisitField.checked,
  };
}

function logAction(text: string) {
  const item = document.createElement("li");
  item.textContent = `${formatClock(state.minute)} · ${text}`;
  history.append(item);
}

function startVisit(input: QuestInput, focus = false) {
  state = startQuest(input);
  history.replaceChildren();
  logAction("Визит начат");
  writeLocation();
  render(focus);
}

function selectPerson(id: QuestId, key = "standard") {
  activeId = id;
  for (const [person, nav] of navigation)
    nav.setAttribute("aria-pressed", String(id === person));
  presets = getPresets(id);
  presetSelect.replaceChildren(
    ...presets.map(({ key, label }) => new Option(label, key)),
    new Option("Свои условия", ""),
  );
  presetSelect.value = key;
  if (!presets.some((preset) => preset.key === key))
    presetSelect.value = "standard";
  selectPreset();
}

function selectPreset() {
  const preset = presets.find(({ key }) => key === presetSelect.value);
  if (!preset) return;
  fillFields(preset.input);
  startVisit(preset.input);
}

function durationLabel(minutes: number) {
  const seconds = Math.round(minutes * 60);
  const wholeMinutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  if (wholeMinutes === 0) return `${remainder} сек`;
  return remainder
    ? `${wholeMinutes} мин ${remainder} сек`
    : `${wholeMinutes} мин`;
}

function frameUrl(art: string) {
  return frames[`../../src/assets/quests/frames/${art}.webp`];
}

function portraitUrl(id: QuestId) {
  return portraits[`../../src/assets/quests/avatars/${id}.png`];
}

function renderMessage({ title, topMessage }: QuestView) {
  sceneMessage.hidden = !topMessage;
  sceneMessageSender.textContent = topMessage ? `Сообщение · ${title}` : "";
  sceneMessageText.textContent = topMessage ?? "";
  const src = topMessage ? portraitUrl(state.id) : undefined;
  if (src && sceneMessagePortrait.getAttribute("src") !== src)
    sceneMessagePortrait.src = src;
  sceneMessagePortrait.hidden = !src;
  sceneTitle.setAttribute(
    "aria-describedby",
    topMessage ? "scene-message-sender scene-message-text" : "scene-text",
  );
}

function renderFrame({ art: frame }: QuestView) {
  const src = frameUrl(frame);
  if (src) {
    if (sceneImage.getAttribute("src") !== src) sceneImage.src = src;
    sceneImage.alt = descriptions[frame] ?? "";
  } else {
    sceneImage.removeAttribute("src");
  }
  sceneFrame.hidden = !src;
  sceneUnavailable.hidden = Boolean(src);
}

function render(focus = false) {
  const previousFrame = sceneImage.getAttribute("src");
  const view = questView(state);
  sceneTitle.textContent = view.title;
  sceneText.textContent = view.text;
  sceneText.hidden = !view.text;
  renderMessage(view);
  renderFrame(view);
  sceneActions.hidden = view.actions.length === 0;
  sceneActions.replaceChildren();
  const renderedState = state;
  for (const action of view.actions) {
    const row = document.createElement("div");
    row.className = "action-row";
    const button = document.createElement("button");
    button.type = "button";
    button.className = action.id === "map" ? "scene-back" : "scene-choice";
    const label = document.createElement("span");
    label.textContent = action.label;
    button.append(label);
    if (action.minutes !== undefined && action.minutes > 0) {
      const badge = document.createElement("span");
      badge.className = "duration";
      badge.textContent = durationLabel(action.minutes);
      button.append(" ", badge);
    }
    button.disabled = Boolean(action.disabledReason);
    button.addEventListener("click", () => {
      if (state !== renderedState) return;
      const next = chooseQuestAction(state, action.id, renderedState.revision);
      if (next === state) return;
      const delta = next.minute - state.minute;
      state = next;
      logAction(
        delta > 0 ? `${action.label} (+${durationLabel(delta)})` : action.label,
      );
      render(true);
    });
    row.append(button);
    if (action.disabledReason) {
      const reason = document.createElement("p");
      reason.id = `action-reason-${action.id}`;
      reason.className = "action-reason";
      reason.textContent = action.disabledReason;
      button.setAttribute("aria-describedby", reason.id);
      row.append(reason);
    }
    sceneActions.append(row);
  }

  const time = formatClock(state.minute);
  clock.textContent = time;
  clock.dateTime = time;
  element("current-cargo").textContent = `${state.cargo} / 2`;
  element("current-delivered").textContent =
    `${state.delivered} / ${requiredBoxes(state.id)}`;
  element("bonus").textContent = state.bonus > 0 ? `+${state.bonus}` : "0";
  element("parking").textContent =
    state.parking === "approach"
      ? `Фургон на подъезде к двору · ${RUSLAN_TRIGGER_PROGRESS * 100}% маршрута`
      : "Фургон у дома";
  const exit = element("exit");
  exit.hidden = state.exit === null;
  exit.textContent =
    state.exit === "results" ? "Переход к итогам смены" : "Возврат на карту";
  visitTools.hidden = state.exit !== "map";
  returnButton.hidden =
    state.id !== "oksana" || state.delivered !== 1 || !state.servedVisit;
  if (focus) {
    sceneTitle.focus({ preventScroll: true });
    const { top, bottom } = sceneTitle.getBoundingClientRect();
    if (
      previousFrame !== sceneImage.getAttribute("src") ||
      top < 0 ||
      bottom > innerHeight
    )
      (sceneMessage.hidden ? sceneMedia : sceneMessage).scrollIntoView({
        block: "start",
      });
  }
}

function addPerson(id: QuestId) {
  const person = people[id];
  const button = document.createElement("button");
  button.type = "button";
  button.className = "person";
  button.setAttribute("aria-label", person.name);
  const picture = document.createElement("img");
  const portrait = portraitUrl(id);
  if (portrait) picture.src = portrait;
  picture.alt = "";
  picture.width = 52;
  picture.height = 52;
  const caption = document.createElement("span");
  const name = document.createElement("strong");
  name.textContent = person.name;
  const visit = document.createElement("small");
  visit.textContent = person.visit;
  caption.append(name, visit);
  button.append(picture, caption);
  button.addEventListener("click", () => selectPerson(id));
  navigation.set(id, button);
  element("characters").append(button);
}

for (const id of Object.keys(people)) if (isQuestId(id)) addPerson(id);

presetSelect.addEventListener("change", selectPreset);
form.addEventListener("change", (event) => {
  if (event.target !== presetSelect) presetSelect.value = "";
});
arrivalField.addEventListener("input", () =>
  arrivalField.setCustomValidity(""),
);
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const input = readFields();
  if (!(input.minute >= startMinute && input.minute <= QUEST_END_MINUTE)) {
    arrivalField.setCustomValidity("Укажите время с 15:40 до 18:30.");
    arrivalField.reportValidity();
    return;
  }
  startVisit(input, true);
});
sceneImage.addEventListener("error", () => {
  sceneFrame.hidden = true;
  sceneUnavailable.hidden = false;
});
reopenButton.addEventListener("click", () => {
  const next = reopenQuest(state);
  if (next === state) return;
  state = next;
  logAction("Встреча открыта повторно");
  render(true);
});
returnButton.addEventListener("click", () => {
  const input: QuestInput = {
    id: state.id,
    minute: state.minute,
    cargo: state.cargo === 2 ? 2 : 1,
    delivered: state.delivered,
    firstVisit: false,
    lastDelivery: lastDeliveryField.checked,
  };
  presetSelect.value = "";
  fillFields(input);
  state = startQuest(input);
  logAction("Новый приезд со второй коробкой");
  writeLocation();
  render(true);
});

selectPerson(activeId, params.get("case") ?? "standard");
