import { questArtDescription, questArtUrl } from "./quest-art";
import { chooseQuestAction, questView, startQuest } from "./quests";
import { orders } from "./shift";
import { formatDuration, formatTime } from "./shift-hud";
import "./quest-frame.css";
import "./quest-preview.css";

export function openQuestPreview(id: string, returnFocus: HTMLElement) {
  const order = orders.find((entry) => entry.id === id);
  if (!order) return;

  let state = startQuest({
    id: order.id,
    minute: 17 * 60 + 10,
    cargo: order.boxes === 2 ? 2 : 1,
  });
  const dialog = document.createElement("dialog");
  dialog.className = "quest-preview";
  dialog.setAttribute("aria-labelledby", "quest-preview-title");
  dialog.innerHTML = `
    <header class="quest-preview-header">
      <h2 id="quest-preview-title" tabindex="-1" aria-describedby="quest-preview-dialogue"></h2>
      <time aria-label="Время визита"></time>
      <button type="button" class="icon-button" aria-label="Закрыть примерку">×</button>
    </header>
    <div class="quest-preview-frame">
      <img class="quest-preview-art" alt="">
      <aside class="quest-frame__message" hidden>
        <span class="quest-frame__sender">Руслан</span>
        <p class="quest-frame__text"></p>
      </aside>
    </div>
    <div class="quest-preview-body">
      <p id="quest-preview-dialogue"></p>
      <div class="quest-preview-actions"></div>
    </div>
  `;
  function find<T extends HTMLElement = HTMLElement>(selector: string): T {
    const match = dialog.querySelector<T>(selector);
    if (!match) throw new Error(`Missing quest preview element: ${selector}`);
    return match;
  }
  const title = find("h2");
  const time = find<HTMLTimeElement>("time");
  const image = find<HTMLImageElement>("img");
  const message = find("aside");
  const messageText = find(".quest-frame__text");
  const close = find("button");
  const dialogue = find("#quest-preview-dialogue");
  const actions = find(".quest-preview-actions");

  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove();
      returnFocus.focus({ preventScroll: true });
    },
    { once: true },
  );

  function render(resetScroll: boolean, retainedAction?: string) {
    const view = questView(state);
    const imageUrl = questArtUrl(view.art);
    const clock = formatTime(state.minute);
    title.textContent = view.title;
    time.textContent = clock;
    time.dateTime = clock;
    image.alt = questArtDescription(view.art);
    if (imageUrl) image.src = imageUrl;
    else image.removeAttribute("src");
    message.hidden = !view.topMessage;
    messageText.textContent = view.topMessage ?? "";
    dialogue.textContent = view.text;
    dialogue.hidden = !view.text;
    actions.replaceChildren();

    if (state.exit) {
      const done = document.createElement("button");
      done.type = "button";
      done.className = "primary-button";
      done.textContent = "Закрыть примерку";
      done.addEventListener("click", () => dialog.close());
      actions.append(done);
    }
    const rendered = state;
    let focusTarget: HTMLButtonElement | undefined;
    for (const [index, action] of view.actions.entries()) {
      const button = document.createElement("button");
      button.type = "button";
      button.classList.toggle(
        "primary-button",
        index === 0 && view.actions.length === 1,
      );
      button.textContent = action.minutes
        ? `${action.label} · ${formatDuration(action.minutes)}`
        : action.label;
      button.disabled = Boolean(action.disabledReason);
      if (action.id === retainedAction && !button.disabled)
        focusTarget = button;
      button.addEventListener("click", () => {
        if (state !== rendered) return;
        const next = chooseQuestAction(state, action.id, rendered.revision);
        if (next === state) return;
        state = next;
        render(questView(next).art !== view.art, action.id);
      });
      actions.append(button);
      if (action.disabledReason) {
        const reason = document.createElement("small");
        reason.id = `quest-preview-reason-${action.id}`;
        reason.textContent = action.disabledReason;
        button.setAttribute("aria-describedby", reason.id);
        actions.append(reason);
      }
    }

    if (resetScroll) dialog.scrollTop = 0;
    (focusTarget ?? title).focus({ preventScroll: true });
  }

  document.body.append(dialog);
  dialog.showModal();
  render(true);
}
