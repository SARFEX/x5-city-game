import { expect, test } from "@playwright/test";
import { applyArterialLanes } from "../src/city/driving-lanes";
import type { Point, RoadKind, RoadSegment } from "../src/city/navigation";

const worldHeight = 1646;

function line(kind: RoadKind, from: Point, to: Point): RoadSegment {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 4);
  const points = Array.from({ length: steps + 1 }, (_, step) => ({
    x: from.x + ((to.x - from.x) * step) / steps,
    y: from.y + ((to.y - from.y) * step) / steps,
  }));
  return { kind, points };
}

test("держит правую сторону изгиба в обоих направлениях и сохраняет точки остановки", () => {
  const centerY = (x: number) => 200 + ((x - 200) / 20) ** 2;
  const points = Array.from({ length: 51 }, (_, index) => {
    const x = 100 + index * 4;
    return { x, y: centerY(x) };
  });
  const start = points[0];
  const end = points.at(-1);
  const forward = applyArterialLanes(
    { minutes: 3, segments: [{ kind: "arterial", points }] },
    worldHeight,
  ).segments[0].points;
  const backward = applyArterialLanes(
    {
      minutes: 3,
      segments: [{ kind: "arterial", points: [...points].reverse() }],
    },
    worldHeight,
  ).segments[0].points;

  expect(forward[0]).toEqual(start);
  expect(forward.at(-1)).toEqual(end);
  expect(backward[0]).toEqual(end);
  expect(backward.at(-1)).toEqual(start);

  const acrossBend = ({ x }: Point) => x >= 160 && x <= 240;
  const forwardInBend = forward.filter(acrossBend);
  const backwardInBend = backward.filter(acrossBend);
  expect(forwardInBend.length).toBeGreaterThan(0);
  expect(backwardInBend.length).toBeGreaterThan(0);
  for (const { x, y } of forwardInBend) expect(y).toBeGreaterThan(centerY(x));
  for (const { x, y } of backwardInBend) expect(y).toBeLessThan(centerY(x));
});

test("плавно переходит на магистраль и обратно, сохраняя проезды и время маршрута", () => {
  const entry = { x: 140, y: 200 };
  const exit = { x: 340, y: 200 };
  const approach = line("local", { x: 100, y: 220 }, entry);
  const arterial = line("arterial", entry, exit);
  const departure = line("local", exit, { x: 380, y: 230 });
  const route = applyArterialLanes(
    { minutes: 7, segments: [approach, arterial, departure] },
    worldHeight,
  );
  const [approachLane, arterialLane, departureLane] = route.segments;

  expect(route.minutes).toBe(7);
  expect(approachLane).toEqual(approach);
  expect(departureLane).toEqual(departure);
  expect(arterialLane.points[0]).toEqual(entry);
  expect(arterialLane.points.at(-1)).toEqual(exit);
  const largestOffset = Math.max(
    ...arterialLane.points.map(({ y }) => y - entry.y),
  );
  const entryOffset = arterialLane.points[1].y - entry.y;
  const exitOffset = (arterialLane.points.at(-2)?.y ?? exit.y) - exit.y;
  expect(entryOffset).toBeGreaterThan(0);
  expect(entryOffset).toBeLessThan(largestOffset);
  expect(exitOffset).toBeGreaterThan(0);
  expect(exitOffset).toBeLessThan(largestOffset);
});

test("сохраняет правую полосу на плавном стыке с коротким участком магистрали", () => {
  const start = { x: 100, y: 200 };
  const join = { x: 112, y: 200 };
  const end = { x: 240, y: 212 };
  const forward = applyArterialLanes(
    {
      minutes: 2,
      segments: [line("arterial", start, join), line("arterial", join, end)],
    },
    worldHeight,
  );
  const backward = applyArterialLanes(
    {
      minutes: 2,
      segments: [line("arterial", end, join), line("arterial", join, start)],
    },
    worldHeight,
  );
  const forwardJoin = forward.segments[1].points[0];
  const backwardJoin = backward.segments[1].points[0];

  expect(forward.segments[0].points.at(-1)).toEqual(forwardJoin);
  expect(backward.segments[0].points.at(-1)).toEqual(backwardJoin);
  expect(forwardJoin.y).toBeGreaterThan(join.y);
  expect(backwardJoin.y).toBeLessThan(join.y);
});

test("проходит резкий поворот через общую точку и возвращается на правую сторону", () => {
  const corner = { x: 220, y: 320 };
  const route = applyArterialLanes(
    {
      minutes: 3,
      segments: [
        line("arterial", { x: 100, y: corner.y }, corner),
        line("arterial", corner, { x: corner.x, y: 200 }),
      ],
    },
    worldHeight,
  );
  const [incoming, outgoing] = route.segments.map(({ points }) => points);

  expect(incoming.at(-1)).toEqual(corner);
  expect(outgoing[0]).toEqual(corner);
  expect(incoming.some(({ y }) => y > corner.y)).toBe(true);
  expect(outgoing.some(({ x }) => x > corner.x)).toBe(true);
});
