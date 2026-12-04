import { expect, test } from "@playwright/test";
import type { DrivingSegment } from "../src/city/intersections";
import {
  brakingDuration,
  brakingTravelTime,
  createMotion,
  nearestCarFrame,
} from "../src/game/city-motion";

test("замедляет машину у стыка, плавно меняет ракурс и соблюдает координаты остановки", () => {
  const start = { x: 0, y: 0 };
  const corner = { x: 40, y: 0 };
  const end = { x: 40, y: 40 };
  const segments: DrivingSegment[] = [
    { kind: "local", points: [start, { x: 36, y: 0 }, corner] },
    { kind: "local", points: [corner, { x: 40, y: 4 }, end] },
  ];
  const motion = createMotion(segments);
  if (!motion) throw new Error("У маршрута нет траектории");

  expect(motion.duration).toBeGreaterThan(80 / 73);
  expect(motion.poseAt(0)).toEqual({ position: start, angle: 0 });
  const turn = motion.poseAt(motion.duration / 2);
  expect(turn.position.x).toBeCloseTo(corner.x);
  expect(turn.position.y).toBeCloseTo(corner.y);
  expect(turn.angle).toBeCloseTo(45);
  expect(motion.poseAt(motion.duration)).toEqual({ position: end, angle: 90 });
});

test("время зависит от стоимости текущего участка и его пройденной части", () => {
  const junction = { x: 110, y: 0 };
  const segments: DrivingSegment[] = [
    {
      kind: "arterial",
      points: [{ x: 0, y: 0 }, junction],
      minutesAtPoints: [0, 2],
    },
    {
      kind: "local",
      points: [junction, { x: 183, y: 0 }],
      minutesAtPoints: [0, 5],
    },
  ];
  const motion = createMotion(segments);
  if (!motion) throw new Error("У маршрута нет траектории");

  expect(motion.duration).toBe(2);
  expect(motion.minutesAt(0)).toBe(0);
  expect(motion.minutesAt(0.5)).toBe(1);
  expect(motion.minutesAt(1)).toBe(2);
  expect(motion.minutesAt(1.5)).toBe(4.5);
  expect(motion.minutesAt(2)).toBe(7);
  expect(motion.remainingAt(1).segments[0]).toBe(segments[1]);
  expect(motion.remainingAt(2)).toEqual({ minutes: 0, segments: [] });

  const almostArrived = motion.duration - 1e-10;
  const remaining = motion.remainingAt(almostArrived);
  expect(remaining.minutes).toBeGreaterThan(0);
  expect(motion.minutesAt(almostArrived) + remaining.minutes).toBeCloseTo(7);
  expect(remaining.segments[0].points[0]).toEqual(
    motion.poseAt(almostArrived).position,
  );
});

test("повторная остановка на повороте сохраняет траекторию и остаток стоимости", () => {
  const entry = { x: 73, y: 0 };
  const turn = { x: 95, y: 0 };
  const exit = { x: 95, y: 22 };
  const segments: DrivingSegment[] = [
    {
      kind: "local",
      points: [{ x: 0, y: 0 }, entry],
      minutesAtPoints: [0, 4],
    },
    {
      kind: "local",
      maneuver: true,
      points: [entry, turn, exit],
      minutesAtPoints: [0, 1, 3],
    },
    {
      kind: "local",
      points: [exit, { x: 95, y: 95 }],
      minutesAtPoints: [0, 2],
    },
  ];
  const motion = createMotion(segments);
  if (!motion) throw new Error("У маршрута нет траектории");

  const stop = 73 / 44 + 0.25;
  const spent = motion.minutesAt(stop);
  const remaining = motion.remainingAt(stop);
  const stoppedPosition = motion.poseAt(stop).position;
  expect(spent).toBeCloseTo(4.5);
  expect(remaining.minutes).toBeCloseTo(4.5);
  expect(remaining.segments[0]).toMatchObject({
    maneuver: true,
    points: [stoppedPosition, turn, exit],
  });
  expect(remaining.segments[0].minutesAtPoints?.[0]).toBe(0);
  expect(remaining.segments[0].minutesAtPoints?.[1]).toBeCloseTo(0.5);
  expect(remaining.segments[0].minutesAtPoints?.[2]).toBeCloseTo(2.5);
  expect(remaining.segments[1]).toBe(segments[2]);
  expect(motion.remainingAt(73 / 44 + 0.5).segments[0].points).toEqual([
    turn,
    exit,
  ]);

  const resumed = createMotion(remaining.segments);
  if (!resumed) throw new Error("У остатка маршрута нет траектории");

  expect(resumed.poseAt(0).position).toEqual(stoppedPosition);
  expect(resumed.minutesAt(0.5)).toBeCloseTo(1.5);
  const finalLeg = resumed.remainingAt(0.5);
  expect(finalLeg.segments[0].points[0]).toEqual(resumed.poseAt(0.5).position);
  expect(spent + resumed.minutesAt(0.5) + finalLeg.minutes).toBeCloseTo(9);
});

test("за 200 мс останавливает машину, продвигая её всё медленнее", () => {
  expect(brakingDuration).toBe(0.2);
  expect(brakingTravelTime(0)).toBe(0);
  expect(brakingTravelTime(brakingDuration / 4)).toBeCloseTo(0.04375);
  expect(brakingTravelTime(brakingDuration / 2)).toBeCloseTo(0.075);
  expect(brakingTravelTime((brakingDuration * 3) / 4)).toBeCloseTo(0.09375);
  expect(brakingTravelTime(brakingDuration)).toBeCloseTo(0.1);
  expect(brakingTravelTime(brakingDuration * 2)).toBeCloseTo(0.1);
});

test("выбирает ближайший ракурс по кругу на границе 0°", () => {
  const frames = [0, 15, 180, 345].map((screenAngle) => ({ screenAngle }));
  expect(nearestCarFrame(frames, -1)).toBe(0);
  expect(nearestCarFrame(frames, -10)).toBe(3);
  expect(nearestCarFrame(frames, 7)).toBe(0);
  expect(nearestCarFrame(frames, 8)).toBe(1);
});
