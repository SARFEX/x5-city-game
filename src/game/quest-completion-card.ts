import { createQuestActionButton } from "./quest-action";
import { questAvatarUrl } from "./quest-art";
import type { QuestCompletion } from "./quest-completion";
import "./quest-completion-card.css";

const bonusLabels: Record<QuestCompletion["id"], string> = {
  oksana: "Бонус за своевременную доставку",
  tamara: "Бонус за тёплую встречу",
  lera: "Бонус за сообщение по приезде",
  ruslan: "Бонус за доставку во время ремонта",
  pavel: "Бонус за гостинец для Васьки",
};

export function createQuestCompletionCard(
  completion: QuestCompletion,
  exit: "map" | "results",
  onContinue: () => void,
): HTMLElement {
  const card = document.createElement("div");
  card.className = "quest-completion";

  const hero = document.createElement("header");
  hero.className = "quest-completion__hero";
  const avatarUrl = questAvatarUrl(completion.id);
  if (avatarUrl) {
    const avatar = document.createElement("img");
    avatar.className = "quest-completion__avatar";
    avatar.src = avatarUrl;
    avatar.alt = "";
    avatar.width = 52;
    avatar.height = 52;
    hero.append(avatar);
  }
  const heading = document.createElement("h2");
  heading.id = "quest-completion-title";
  heading.tabIndex = -1;
  heading.textContent = "Задача выполнена";
  const recipient = document.createElement("p");
  recipient.textContent = completion.name;
  const heroText = document.createElement("div");
  heroText.append(recipient, heading);
  hero.append(heroText);
  card.append(hero);

  if (completion.bonus > 0) {
    const bonus = document.createElement("p");
    bonus.className = "quest-completion__bonus";
    const star = document.createElement("span");
    star.className = "quest-completion__star";
    star.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.textContent = bonusLabels[completion.id];
    const points = document.createElement("span");
    points.className = "quest-completion__points";
    points.textContent = `+${completion.bonus}`;
    bonus.append(star, label, " ", points);
    card.append(bonus);
  }

  const remaining = document.createElement("section");
  remaining.className = "quest-completion__remaining";
  const listTitle = document.createElement("h3");
  listTitle.textContent = completion.remaining.length
    ? "Оставшиеся задания"
    : "Все задания выполнены";
  remaining.append(listTitle);

  if (completion.remaining.length) {
    const list = document.createElement("ul");
    list.className = "quest-completion__list";
    list.setAttribute("role", "list");
    for (const name of completion.remaining) {
      const item = document.createElement("li");
      const square = document.createElement("span");
      square.className = "quest-completion__checkbox";
      square.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.textContent = name;
      item.append(square, label);
      list.append(item);
    }
    remaining.append(list);
  }
  card.append(remaining);

  const continueButton = createQuestActionButton(
    { id: "next", label: exit === "map" ? "На карту" : "К итогам смены" },
    { emphasis: true },
  );
  continueButton.classList.add("quest-completion__continue");
  continueButton.addEventListener("click", onContinue, { once: true });
  card.append(continueButton);

  return card;
}
