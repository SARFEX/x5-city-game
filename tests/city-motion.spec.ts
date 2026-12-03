import { expect, test } from "@playwright/test";
import { createMotion, nearestCarFrame } from "../src/game/city-motion";

test("замедляет машину у стыка, плавно меняет ракурс и соблюдает координаты остановки", () => {
  const start = { x: 0, y: 0 };
  const corner = { x: 40, y: 0 };
  const end = { x: 40, y: 40 };
  const motion = createMotion([
    { kind: "local", points: [start, { x: 36, y: 0 }, corner] },
    { kind: "local", points: [corner, { x: 40, y: 4 }, end] },
  ]);
  if (!motion) throw new Error("У маршрута нет траектории");

  expect(motion.duration).toBeGreaterThan(80 / 73);
  expect(motion.poseAt(0)).toEqual({ position: start, angle: 0 });
  const turn = motion.poseAt(motion.duration / 2);
  expect(turn.position.x).toBeCloseTo(corner.x);
  expect(turn.position.y).toBeCloseTo(corner.y);
  expect(turn.angle).toBeCloseTo(45);
  expect(motion.poseAt(motion.duration)).toEqual({ position: end, angle: 90 });
});

test("выбирает ближайший ракурс по кругу на границе 0°", () => {
  const frames = [0, 15, 180, 345].map((screenAngle) => ({ screenAngle }));
  expect(nearestCarFrame(frames, -1)).toBe(0);
  expect(nearestCarFrame(frames, -10)).toBe(3);
  expect(nearestCarFrame(frames, 7)).toBe(0);
  expect(nearestCarFrame(frames, 8)).toBe(1);
});
