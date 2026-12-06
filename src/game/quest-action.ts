import type { QuestAction } from "./quests";
import "./quest-action.css";

export function formatQuestDuration(minutes: number) {
  const seconds = Math.round(minutes * 60);
  const wholeMinutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  if (wholeMinutes === 0) return `${remainder} сек`;
  return remainder
    ? `${wholeMinutes} мин ${remainder} сек`
    : `${wholeMinutes} мин`;
}

export function createQuestActionButton(
  action: QuestAction,
  { emphasis = false }: { emphasis?: boolean } = {},
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "quest-action";
  button.disabled = Boolean(action.disabledReason);
  if (action.id === "map" || action.id === "results") {
    button.dataset.variant = "quiet";
  } else if (emphasis) {
    button.dataset.variant = "primary";
  }

  const label = document.createElement("span");
  label.className = "quest-action__label";
  label.textContent = action.label;
  button.append(label);

  if (action.minutes !== undefined && action.minutes > 0) {
    const cost = document.createElement("span");
    cost.className = "quest-action__cost";
    const clock = document.createElement("span");
    clock.className = "quest-action__clock";
    clock.setAttribute("aria-hidden", "true");
    cost.append(clock, formatQuestDuration(action.minutes));
    button.append(" ", cost);
  }
  return button;
}
