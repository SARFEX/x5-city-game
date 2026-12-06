import type { OrderId } from "./shift";

const frames = import.meta.glob<string>("../assets/quests/frames/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
});

const portraits = import.meta.glob<string>("../assets/quests/avatars/*.png", {
  eager: true,
  import: "default",
  query: "?url",
});

const descriptions: Record<string, string> = {
  empty: "Открытый пустой багажник бело-зелёного фургона",
  "parked-yard": "Бело-зелёный фургон припаркован во дворе дома",
  "lera-closed": "Закрытая дверь квартиры Леры на лестничной площадке",
  "lera-door": "Лера в футболке с ласточкой в дверях квартиры",
  "lera-delivered": "Лера улыбается и держит коробку обеими руками",
  "oksana-yard": "Двор с бельевыми верёвками",
  "oksana-closed": "Закрытая дверь квартиры Оксаны",
  "oksana-door": "Оксана принимает коробку у двери своей квартиры",
  "oksana-door-pair":
    "Оксана принимает две коробки у двери. У скамьи стоят детские кроссовки",
  "oksana-farewell-one":
    "Оксана прощается у двери, на скамье стоит одна коробка",
  "oksana-farewell-two":
    "Оксана оглядывается на кухню, на скамье стоят две коробки",
  "pavel-closed": "Закрытая дверь квартиры Павла Ильича",
  "pavel-door": "Павел Ильич и коричневый полосатый кот у табурета в прихожей",
  "pavel-delivered": "Павел Ильич и Васька рядом с доставленной коробкой",
  "pavel-yard": "Вдали от подъезда видна вывеска «Пятёрочки»",
  "pavel-gift":
    "Павел Ильич держит две пачки Dreamies и гладит Ваську, сидящего на коробке",
  "pavel-store":
    "Курьер подносит оранжевую карту «Апельсин» к терминалу, на кассе две пачки Dreamies",
  "ruslan-road": "Фургон перед дорожным ограждением у двора красных домов",
  "ruslan-door": "Руслан в дверях квартиры, на его правой руке синий ортез",
  "ruslan-thanks":
    "Руслан машет левой рукой на прощание. Переданная коробка стоит на тумбе",
  "ruslan-queue": "Очередь автомобилей на выезде из двора",
  "ruslan-cleared": "Машины покидают выезд из двора",
  "tamara-closed": "Закрытая дверь квартиры Тамары",
  "tamara-door": "Тамара с чашкой чая придерживает дверь квартиры",
  "tamara-delivered": "Тамара стоит в комнате рядом с переданной коробкой",
  "tamara-offer": "Тамара с чашкой в руках приглашает доставщика на чай",
  "tamara-tea": "Тамара и её отец за столом на кухне",
};

export function questArtUrl(art: string): string | undefined {
  return frames[`../assets/quests/frames/${art}.webp`];
}

export function questArtDescription(art: string): string {
  return descriptions[art] ?? "";
}

export function questAvatarUrl(id: OrderId): string | undefined {
  return portraits[`../assets/quests/avatars/${id}.png`];
}
