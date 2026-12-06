import { createQuestActionButton } from "./quest-action";
import { questArtDescription, questArtUrl } from "./quest-art";
import {
  chooseQuestAction,
  type QuestState,
  questView,
  startQuest,
} from "./quests";
import { orders } from "./shift";
import "./quest-frame.css";
import "./quest-preview.css";

export function openQuestPreview(id: string, returnFocus: HTMLElement) {
  const order = orders.find((entry) => entry.id === id);
  if (!order) return;

  return openQuestDialog(
    startQuest({
      id: order.id,
      minute: 17 * 60 + 10,
      cargo: order.boxes === 2 ? 2 : 1,
    }),
    { returnFocus },
  );
}

interface QuestDialogOptions {
  returnFocus: HTMLElement;
  onProgress?: (next: QuestState) => void;
  onExit?: (next: QuestState) => void;
}

export function openQuestDialog(
  initial: QuestState,
  { returnFocus, onProgress, onExit }: QuestDialogOptions,
): HTMLDialogElement {
  let state = initial;
  const dialog = document.createElement("dialog");
  dialog.className = "quest-preview";
  dialog.setAttribute("aria-label", questView(state).title);
  dialog.setAttribute("closedby", "none");
  dialog.innerHTML = `
    <div class="quest-preview-frame" tabindex="-1">
      <img class="quest-preview-art" alt="">
      <aside id="quest-preview-message" class="quest-frame__message" hidden>
        <span class="quest-frame__sender"></span>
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
  const frame = find(".quest-preview-frame");
  const image = find<HTMLImageElement>("img");
  const message = find("aside");
  const messageSender = find(".quest-frame__sender");
  const messageText = find(".quest-frame__text");
  const dialogue = find("#quest-preview-dialogue");
  const actions = find(".quest-preview-actions");

  dialog.addEventListener("cancel", (event) => event.preventDefault());
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove();
      returnFocus.focus({ preventScroll: true });
      onExit?.(state);
    },
    { once: true },
  );

  function render(resetScroll: boolean, retainedAction?: string) {
    const view = questView(state);
    const imageUrl = questArtUrl(view.art);
    image.alt = questArtDescription(view.art);
    if (!imageUrl) image.removeAttribute("src");
    else if (image.getAttribute("src") !== imageUrl) image.src = imageUrl;
    message.hidden = !view.topMessage;
    messageSender.textContent = view.topMessage ? view.title : "";
    messageText.textContent = view.topMessage ?? "";
    dialogue.textContent = view.text;
    dialogue.hidden = !view.text;
    if (view.topMessage) frame.setAttribute("aria-describedby", message.id);
    else if (view.text) frame.setAttribute("aria-describedby", dialogue.id);
    else frame.removeAttribute("aria-describedby");
    actions.replaceChildren();

    const rendered = state;
    let focusTarget: HTMLButtonElement | undefined;
    const emphasis =
      view.actions.filter(({ id }) => id !== "map" && id !== "results")
        .length === 1;
    for (const action of view.actions) {
      const button = createQuestActionButton(action, { emphasis });
      if (action.id === retainedAction && !button.disabled)
        focusTarget = button;
      button.addEventListener("click", () => {
        if (!dialog.open || state !== rendered) return;
        const next = chooseQuestAction(state, action.id, rendered.revision);
        if (next === state) return;
        state = next;
        onProgress?.(next);
        if (next.exit) dialog.close();
        else render(questView(next).art !== view.art, action.id);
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
    (focusTarget ?? frame).focus({ preventScroll: true });
  }

  document.body.append(dialog);
  dialog.showModal();
  if (state.exit) dialog.close();
  else render(true);
  return dialog;
}
