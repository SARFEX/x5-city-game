import { createQuestActionButton } from "./quest-action";
import { questArtDescription, questArtUrl } from "./quest-art";
import { getQuestCompletion } from "./quest-completion";
import { createQuestCompletionCard } from "./quest-completion-card";
import {
  chooseQuestAction,
  type QuestArt,
  type QuestState,
  questView,
  startQuest,
} from "./quests";
import { createShift, orders, type Shift } from "./shift";
import "./quest-frame.css";
import "./quest-preview.css";

const slideDuration = 240;
const slideEasing = "cubic-bezier(0.22, 0.72, 0.2, 1)";

export function openQuestPreview(id: string, returnFocus: HTMLElement) {
  const order = orders.find((entry) => entry.id === id);
  if (!order) return;

  return openQuestDialog(
    startQuest({
      id: order.id,
      minute: 17 * 60 + 10,
      cargo: order.boxes === 2 ? 2 : 1,
    }),
    { returnFocus, deliveries: createShift().delivered },
  );
}

interface QuestDialogOptions {
  returnFocus: HTMLElement;
  deliveries: Shift["delivered"];
  onProgress?: (next: QuestState) => void;
  onExit?: (next: QuestState) => void;
}

export function openQuestDialog(
  initial: QuestState,
  { returnFocus, deliveries, onProgress, onExit }: QuestDialogOptions,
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
  let image = find<HTMLImageElement>("img");
  const message = find("aside");
  const messageSender = find(".quest-frame__sender");
  const messageText = find(".quest-frame__text");
  const dialogue = find("#quest-preview-dialogue");
  const actions = find(".quest-preview-actions");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let requestedImage: string | null = null;
  let heightTransition: Animation | undefined;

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

  function renderArt(art: QuestArt, animate: boolean) {
    const url = questArtUrl(art) ?? "";
    if (url === requestedImage) return;
    requestedImage = url;
    const description = questArtDescription(art);
    if (!animate || !image.hasAttribute("src") || !url) {
      image.alt = description;
      if (url) image.src = url;
      else image.removeAttribute("src");
      return;
    }
    if (image.getAttribute("src") === url) return;

    const incoming = new Image();
    incoming.className = image.className;
    incoming.alt = description;
    incoming.src = url;
    void incoming.decode().then(
      () => {
        if (!dialog.open || requestedImage !== url) return;
        const outgoing = image;
        image = incoming;
        outgoing.setAttribute("aria-hidden", "true");
        frame.insertBefore(incoming, message);
        if (reduceMotion.matches) outgoing.remove();
        else {
          incoming.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: slideDuration,
            easing: slideEasing,
          }).onfinish = () => outgoing.remove();
        }
      },
      () => {
        if (requestedImage === url) requestedImage = null;
      },
    );
  }

  function render(resetScroll: boolean, retainedAction?: string) {
    const animate = retainedAction !== undefined && !reduceMotion.matches;
    const previousHeight = animate ? dialog.getBoundingClientRect().height : 0;
    heightTransition?.cancel();

    const view = questView(state);
    renderArt(view.art, animate);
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
        if (!next.exit) {
          render(questView(next).art !== view.art, action.id);
          return;
        }
        const completion = getQuestCompletion(initial, next, deliveries);
        if (!completion) {
          dialog.close();
          return;
        }
        const height = dialog.getBoundingClientRect().height;
        heightTransition?.cancel();
        requestedImage = null;
        const card = createQuestCompletionCard(completion, next.exit, () => {
          dialog.close();
        });
        dialog.replaceChildren(card);
        dialog.setAttribute("aria-labelledby", "quest-completion-title");
        if (!reduceMotion.matches) resizeFrom(height);
        dialog.scrollTop = 0;
        card.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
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

    if (animate) resizeFrom(previousHeight);
    if (resetScroll) {
      dialog.scrollTo({ top: 0, behavior: animate ? "smooth" : "auto" });
    }
    (focusTarget ?? frame).focus({ preventScroll: true });
  }

  function resizeFrom(previousHeight: number) {
    const height = dialog.getBoundingClientRect().height;
    if (height === previousHeight) return;
    heightTransition = dialog.animate(
      [{ height: `${previousHeight}px` }, { height: `${height}px` }],
      { duration: slideDuration, easing: slideEasing },
    );
  }

  document.body.append(dialog);
  dialog.showModal();
  if (state.exit) dialog.close();
  else render(true);
  return dialog;
}
