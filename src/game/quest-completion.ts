import type { QuestState } from "./quests";
import { type OrderId, orders, type Shift } from "./shift";

export interface QuestCompletion {
  id: OrderId;
  name: string;
  bonus: number;
  remaining: readonly { id: OrderId; name: string; boxes: number }[];
}

export function getQuestCompletion(
  initial: QuestState,
  final: QuestState,
  deliveries: Shift["delivered"],
): QuestCompletion | null {
  const order = orders.find(({ id }) => id === final.id);
  if (
    !final.exit ||
    !order ||
    final.delivered !== order.boxes ||
    final.delivered <= initial.delivered
  ) {
    return null;
  }

  return {
    id: order.id,
    name: order.label,
    bonus: Math.max(0, final.bonus - initial.bonus),
    remaining: orders.flatMap(({ id, label, boxes }) =>
      id !== order.id && deliveries[id] < boxes
        ? [{ id, name: label, boxes: boxes - deliveries[id] }]
        : [],
    ),
  };
}
