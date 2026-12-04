import { expect, test } from "@playwright/test";
import roadNetwork from "../src/city/assets/road-network.json" with {
  type: "json",
};
import { createRoadGraph, type Point } from "../src/city/navigation";
import { createTrafficRoutes } from "../src/city/traffic-routes";

const width = 928;
const height = 1646;
const outsideMap = ({ x, y }: Point) => Math.max(-x, x - width, -y, y - height);

test("сквозной трафик использует разные выезды и заканчивает движение за краем карты", () => {
  const graph = createRoadGraph(roadNetwork);
  const routes = createTrafficRoutes(graph, height);
  const entrances = new Set<string>();
  const exits = new Set<string>();
  for (const { segments } of routes) {
    const start = segments[0].points[0];
    const finish = segments.at(-1)?.points.at(-1);
    if (!finish) throw new Error("У маршрута трафика нет выезда");
    entrances.add(`${start.x},${start.y}`);
    exits.add(`${finish.x},${finish.y}`);
    expect(outsideMap(start)).toBeGreaterThan(30);
    expect(outsideMap(finish)).toBeGreaterThan(30);
    expect(Math.hypot(start.x - finish.x, start.y - finish.y)).toBeGreaterThan(
      60,
    );
    for (const [index, segment] of segments.entries()) {
      expect(segment.kind).toBe("arterial");
      expect(segment.minutesAtPoints).toHaveLength(segment.points.length);
      if (index > 0) {
        expect(segment.points[0]).toEqual(segments[index - 1].points.at(-1));
      }
    }
  }
  expect(routes.length).toBeGreaterThanOrEqual(40);
  expect(entrances.size).toBeGreaterThanOrEqual(8);
  expect(exits.size).toBeGreaterThanOrEqual(8);
});
