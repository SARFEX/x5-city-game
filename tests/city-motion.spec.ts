import { expect, test } from "@playwright/test";
import type { DrivingSegment } from "../src/city/intersections";
import {
  brakingDuration,
  brakingTravelTime,
  createMotion,
  nearestCarFrame,
} from "../src/game/city-motion";

type Motion = NonNullable<ReturnType<typeof createMotion>>;

function elapsedAtMinutes(motion: Motion, minutes: number): number {
  let low = 0;
  let high = motion.duration;
  for (let i = 0; i < 50; i++) {
    const time = (low + high) / 2;
    if (motion.minutesAt(time) < minutes) low = time;
    else high = time;
  }
  return high;
}

test("замедляет машину у стыка, плавно меняет ракурс и соблюдает координаты остановки", () => {
  const start = { x: 0, y: 0 };
  const corner = { x: 40, y: 0 };
  const end = { x: 40, y: 40 };
  const segments: DrivingSegment[] = [
    {
      kind: "local",
      points: [start, { x: 36, y: 0 }, corner],
      minutesAtPoints: [0, 0.9, 1],
    },
    {
      kind: "local",
      points: [corner, { x: 40, y: 4 }, end],
      minutesAtPoints: [0, 0.1, 1],
    },
  ];
  const motion = createMotion(segments);
  if (!motion) throw new Error("У маршрута нет траектории");

  expect(motion.duration).toBeGreaterThan(80 / 44);
  expect(motion.poseAt(0)).toEqual({ position: start, angle: 0 });
  const turn = motion.poseAt(elapsedAtMinutes(motion, 1));
  expect(turn.position.x).toBeCloseTo(corner.x);
  expect(turn.position.y).toBeCloseTo(corner.y);
  expect(turn.angle).toBeGreaterThan(42);
  expect(turn.angle).toBeLessThan(48);
  expect(motion.poseAt(motion.duration)).toEqual({ position: end, angle: 90 });
});

test("темп 88 на магистрали и 44 во дворе сохраняет стоимость проезда", () => {
  const junction = { x: 110, y: 0 };
  const segments: DrivingSegment[] = [
    {
      kind: "arterial",
      points: [{ x: 0, y: 0 }, junction],
      minutesAtPoints: [0, 2],
    },
    {
      kind: "local",
      points: [junction, { x: 220, y: 0 }],
      minutesAtPoints: [0, 5],
    },
  ];
  const motion = createMotion(segments);
  if (!motion) throw new Error("У маршрута нет траектории");

  expect(motion.duration).toBeGreaterThan(3.75);
  expect(motion.poseAt(0.5).position.x).toBeCloseTo(44);
  const junctionTime = elapsedAtMinutes(motion, 2);
  expect(motion.poseAt(junctionTime + 0.5).position.x - junction.x).toBeCloseTo(
    22,
  );
  expect(motion.minutesAt(0)).toBe(0);
  expect(motion.minutesAt(0.5)).toBeCloseTo(0.8);
  expect(motion.minutesAt(junctionTime + 1)).toBeCloseTo(4);
  expect(motion.minutesAt(motion.duration)).toBe(7);
  expect(motion.remainingAt(junctionTime + 0.01).segments[0].kind).toBe(
    "local",
  );
  expect(motion.remainingAt(motion.duration)).toEqual({
    minutes: 0,
    segments: [],
  });

  const almostArrived = motion.duration - 1e-10;
  const remaining = motion.remainingAt(almostArrived);
  expect(remaining.minutes).toBeGreaterThan(0);
  expect(motion.minutesAt(almostArrived) + remaining.minutes).toBeCloseTo(7);
  expect(remaining.segments[0].points[0]).toEqual(
    motion.poseAt(almostArrived).position,
  );
});

test("разгоняется постепенно при выезде на магистраль независимо от длины отсечек", () => {
  const local: DrivingSegment = {
    kind: "local",
    points: [
      { x: 0, y: 0 },
      { x: 150, y: 0 },
    ],
    minutesAtPoints: [0, 2],
  };
  const arterial: DrivingSegment = {
    kind: "arterial",
    points: [150, 151, 158, 310, 450].map((x) => ({ x, y: 0 })),
    minutesAtPoints: [0, 0.03, 0.25, 4, 8],
  };
  const motion = createMotion([local, arterial], undefined, true);
  if (!motion) throw new Error("У маршрута нет траектории");

  const speedAt = (time: number) =>
    (motion.poseAt(time + 0.001).position.x - motion.poseAt(time).position.x) /
    0.001;
  expect(speedAt(0)).toBeLessThan(1);
  expect(speedAt(0.25)).toBeGreaterThan(12);
  expect(speedAt(1)).toBeCloseTo(44, 1);
  const junction = elapsedAtMinutes(motion, 2);
  expect(speedAt(junction - 0.001)).toBeCloseTo(speedAt(junction), 0);
  expect(speedAt(junction + 0.25)).toBeGreaterThan(56);
  expect(speedAt(junction + 0.25)).toBeLessThan(64);
  expect(speedAt(junction + 0.875)).toBeCloseTo(88, 1);
  expect(speedAt(motion.duration - 0.001)).toBeLessThan(1);
  expect(motion.minutesAt(motion.duration)).toBe(10);

  const singleEdge = createMotion([arterial], undefined, true);
  const contiguous = createMotion(
    [
      {
        ...arterial,
        points: [
          arterial.points[0],
          arterial.points[arterial.points.length - 1],
        ],
        minutesAtPoints: [0, 8],
      },
    ],
    undefined,
    true,
  );
  expect(singleEdge?.duration).toBeCloseTo(contiguous?.duration ?? 0, 8);
  expect(singleEdge?.poseAt(0.4).position.x).toBeCloseTo(
    contiguous?.poseAt(0.4).position.x ?? 0,
    8,
  );
});

test("повторная остановка на повороте сохраняет траекторию и остаток стоимости", () => {
  const entry = { x: 66, y: 0 };
  const turn = { x: 99, y: 0 };
  const exit = { x: 99, y: 33 };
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
      points: [exit, { x: 99, y: 99 }],
      minutesAtPoints: [0, 2],
    },
  ];
  const motion = createMotion(segments);
  if (!motion) throw new Error("У маршрута нет траектории");

  const stop = elapsedAtMinutes(motion, 4.5);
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

  const resumed = createMotion(remaining.segments, undefined, true);
  if (!resumed) throw new Error("У остатка маршрута нет траектории");

  expect(resumed.poseAt(0).position).toEqual(stoppedPosition);
  const nextStop = elapsedAtMinutes(resumed, 1.5);
  const finalLeg = resumed.remainingAt(nextStop);
  expect(finalLeg.segments[0].points[0]).toEqual(
    resumed.poseAt(nextStop).position,
  );
  expect(spent + resumed.minutesAt(nextStop) + finalLeg.minutes).toBeCloseTo(9);
});

test("дальние машины визуально едут медленнее с тем же игровым временем", () => {
  const worldHeight = 1646;
  const motionAtDepth = (y: number) => {
    const motion = createMotion(
      [
        {
          kind: "arterial",
          points: [
            { x: 0, y },
            { x: 110, y },
          ],
          minutesAtPoints: [0, 3],
        },
      ],
      worldHeight,
    );
    if (!motion) throw new Error("У маршрута нет траектории");
    return motion;
  };
  const far = motionAtDepth(300);
  const middle = motionAtDepth(600);
  const near = motionAtDepth(1000);
  expect(far.duration).toBeGreaterThan(middle.duration);
  expect(middle.duration).toBeGreaterThan(near.duration);
  expect(near.duration).toBeCloseTo(1.25);
  const speedRatio = far.poseAt(0.5).position.x / near.poseAt(0.5).position.x;
  expect(speedRatio).toBeGreaterThan(0.75);
  expect(speedRatio).toBeLessThan(0.8);
  expect(far.minutesAt(far.duration)).toBe(3);

  const stop = 0.5 + brakingTravelTime(brakingDuration);
  const remaining = far.remainingAt(stop);
  const resumed = createMotion(remaining.segments, worldHeight);
  if (!resumed) throw new Error("У остатка маршрута нет траектории");
  expect(resumed.poseAt(0).position).toEqual(far.poseAt(stop).position);
  expect(resumed.poseAt(resumed.duration).position).toEqual({ x: 110, y: 300 });
  expect(far.minutesAt(stop) + resumed.minutesAt(resumed.duration)).toBeCloseTo(
    3,
  );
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
