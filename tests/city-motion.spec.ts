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
  expect(motion.segmentAt(motion.duration / 4)).toBe(segments[0]);
  expect(motion.segmentAt((motion.duration * 3) / 4)).toBe(segments[1]);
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
