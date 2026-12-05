import { expect, test } from "@playwright/test";
import roadNetwork from "../src/city/assets/road-network.json" with {
  type: "json",
};
import { applyArterialLanes } from "../src/city/driving-lanes";
import {
  type DrivingRoute,
  roundIntersections,
} from "../src/city/intersections";
import {
  createRoadGraph,
  type Parking,
  type Point,
} from "../src/city/navigation";
import { createTrafficRoutes } from "../src/city/traffic-routes";
import { createMotion } from "../src/game/city-motion";
import {
  createCityTraffic,
  trafficCarScale,
  type VehiclePose,
  vehiclesOverlap,
} from "../src/game/city-traffic";

const worldHeight = 1646;
const tick = 1 / 60;

function lane(from: Point, to: Point): DrivingRoute {
  return { minutes: 0, segments: [{ kind: "arterial", points: [from, to] }] };
}

function randomSequence(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function requireClearance(
  player: VehiclePose,
  cars: ReturnType<typeof createCityTraffic>["vehicles"],
) {
  for (const [index, car] of cars.entries()) {
    if (vehiclesOverlap(player, car, worldHeight, 1, trafficCarScale)) {
      throw new Error(`Машина ${car.id} пересекла машину игрока`);
    }
    for (const other of cars.slice(index + 1)) {
      if (
        vehiclesOverlap(
          car,
          other,
          worldHeight,
          trafficCarScale,
          trafficCarScale,
        )
      ) {
        throw new Error(`Машины ${car.id} и ${other.id} пересеклись`);
      }
    }
  }
}

test("машины безопасно проезжают перекрёсток и освобождают выезды", () => {
  const west = { x: -40, y: 440 };
  const east = { x: 360, y: 440 };
  const north = { x: 160, y: 190 };
  const south = { x: 160, y: 690 };
  const traffic = createCityTraffic(
    [lane(west, east), lane(north, south), lane(east, west)],
    worldHeight,
    8,
    randomSequence(91),
  );
  const parked = { position: { x: -120, y: 440 }, angle: 0 };
  const finished = new Set<number>();
  const models = new Set<number>();
  const seen = new Map<number, Point>();
  for (let frame = 0; frame < 3600; frame++) {
    traffic.step(tick, parked, parked);
    requireClearance(parked, traffic.vehicles);
    const active = new Set(traffic.vehicles.map(({ id }) => id));
    for (const car of traffic.vehicles) {
      if (!seen.has(car.id))
        expect([west, east, north]).toContainEqual(car.position);
      models.add(car.model);
      seen.set(car.id, car.position);
    }
    for (const [id, point] of seen) {
      if (active.has(id)) continue;
      const nearExit = [west, east, south].some(
        (exit) => Math.hypot(exit.x - point.x, exit.y - point.y) < 3,
      );
      expect(nearExit).toBe(true);
      finished.add(id);
      seen.delete(id);
    }
    expect(traffic.vehicles.length).toBeLessThanOrEqual(18);
  }
  expect(finished.size).toBeGreaterThan(20);
  expect(models.size).toBeGreaterThan(4);
});

test("в свободном потоке одновременно едут до восемнадцати машин", () => {
  const route = lane({ x: -40, y: 440 }, { x: 2360, y: 440 });
  const traffic = createCityTraffic([route], worldHeight, 8, () => 0.3);
  const player = { position: { x: 140, y: 370 }, angle: 90 };
  for (let frame = 0; frame < 1200; frame++) {
    traffic.step(tick, player, player);
    requireClearance(player, traffic.vehicles);
  }
  expect(traffic.vehicles).toHaveLength(18);
});

test("новые машины распределяются по северу, центру и западу, а занятый въезд пропускают", () => {
  const normal = lane({ x: -40, y: 800 }, { x: 800, y: 800 });
  const north = lane({ x: -40, y: 200 }, { x: 800, y: 200 });
  const center = lane({ x: -40, y: 380 }, { x: 800, y: 380 });
  const west = lane({ x: -40, y: 530 }, { x: 800, y: 530 });
  const routes = [
    normal,
    { ...north, regions: ["north"] as const },
    { ...center, regions: ["center"] as const },
    { ...west, regions: ["west"] as const },
  ];
  const traffic = createCityTraffic(routes, worldHeight, 8, () => 0);
  const parked = { position: { x: -140, y: 200 }, angle: 0 };
  for (let frame = 0; frame < 160; frame++) traffic.step(tick, parked, parked);
  expect(traffic.vehicles.map(({ position }) => position.y)).toEqual([
    200, 380, 530, 380, 800,
  ]);

  traffic.reset();
  const atNorthEntrance = { position: { x: -40, y: 200 }, angle: 0 };
  for (let frame = 0; frame < 50; frame++) {
    traffic.step(tick, atNorthEntrance, atNorthEntrance);
  }
  expect(traffic.vehicles.map(({ position }) => position.y)).toEqual([
    800, 380,
  ]);
});

test("машины выстраиваются за остановившимся игроком и продолжают ехать после освобождения полосы", () => {
  const route = lane({ x: -50, y: 440 }, { x: 310, y: 440 });
  const traffic = createCityTraffic(
    [route],
    worldHeight,
    3,
    randomSequence(1234),
  );
  let player = { position: { x: 140, y: 440 }, angle: 0 };
  for (let frame = 0; frame < 240; frame++) {
    traffic.step(tick, player, player);
    requireClearance(player, traffic.vehicles);
  }
  expect(traffic.vehicles.length).toBeGreaterThan(2);
  expect(
    traffic.vehicles.every((car) => car.position.x < player.position.x),
  ).toBe(true);

  for (let frame = 0; frame < 300; frame++) {
    const next = {
      position: { x: player.position.x, y: player.position.y + 1 },
      angle: 90,
    };
    if (traffic.step(tick, player, next)) player = next;
    requireClearance(player, traffic.vehicles);
  }
  expect(
    traffic.vehicles.some((car) => car.position.x > player.position.x),
  ).toBe(true);
});

test("машина игрока уступает до занятой полосы и не перескакивает через неё", () => {
  const route = lane({ x: -50, y: 440 }, { x: 550, y: 440 });
  const traffic = createCityTraffic(
    [route],
    worldHeight,
    1,
    randomSequence(42),
  );
  const player = { position: { x: 140, y: 370 }, angle: 90 };
  const approach = { position: { x: 140, y: 371 }, angle: 90 };
  const crossing = { position: { x: 140, y: 510 }, angle: 90 };
  let blocked = false;
  for (let frame = 0; frame < 300 && !blocked; frame++) {
    traffic.step(tick, player, player);
    if (traffic.vehicles.some((car) => Math.abs(car.position.x - 140) < 3)) {
      expect(traffic.step(tick, player, approach, crossing)).toBe(false);
      blocked = !traffic.step(tick, player, crossing);
      requireClearance(player, traffic.vehicles);
    }
  }
  expect(blocked).toBe(true);
});

test("две непересекающиеся встречные полосы используются одновременно", () => {
  const eastbound = lane({ x: -50, y: 440 }, { x: 550, y: 440 });
  const westbound = lane({ x: 550, y: 430 }, { x: -50, y: 430 });
  const traffic = createCityTraffic(
    [eastbound, westbound],
    worldHeight,
    3,
    randomSequence(12),
  );
  const player = { position: { x: 140, y: 370 }, angle: 90 };
  let passed = false;
  for (let frame = 0; frame < 420; frame++) {
    traffic.step(tick, player, player);
    requireClearance(player, traffic.vehicles);
    passed ||= traffic.vehicles.some((a) =>
      traffic.vehicles.some(
        (b) => a.angle !== b.angle && Math.abs(a.position.x - b.position.x) < 3,
      ),
    );
  }
  expect(passed).toBe(true);
});

test("в однополосном конфликте встречная машина освобождает путь игроку", () => {
  const route = lane({ x: -40, y: 440 }, { x: 460, y: 440 });
  const traffic = createCityTraffic([route], worldHeight, 3, () => 0.1);
  let player = { position: { x: 340, y: 440 }, angle: 180 };
  for (let frame = 0; frame < 110; frame++) traffic.step(tick, player, player);
  for (let frame = 0; frame < 960 && player.position.x > 40; frame++) {
    const next = {
      position: { x: player.position.x - 1.6, y: player.position.y },
      angle: 180,
    };
    if (traffic.step(tick, player, next)) player = next;
    requireClearance(player, traffic.vehicles);
  }
  expect(player.position.x).toBeLessThanOrEqual(40);
});

test("встречная машина уступает игроку, пока на соседней дороге продолжаются въезды", () => {
  const independent = lane({ x: -40, y: 730 }, { x: 760, y: 730 });
  const eastbound = lane({ x: -40, y: 440 }, { x: 460, y: 440 });
  const playerRoute = lane({ x: 340, y: 440 }, { x: 40, y: 440 });
  const motion = createMotion(playerRoute.segments, worldHeight, true);
  if (!motion) throw new Error("У рейса нет траектории");
  const traffic = createCityTraffic(
    [
      { ...independent, regions: ["west"] as const },
      { ...eastbound, regions: ["north"] as const },
    ],
    worldHeight,
    3,
    () => 0.1,
  );
  let elapsed = 0;
  let player = motion.poseAt(0);
  const seen = new Set<number>();
  for (let frame = 0; frame < 48; frame++) {
    traffic.step(tick, player, player);
    for (const { id } of traffic.vehicles) seen.add(id);
  }

  let waited = 0;
  let enteredWhileWaiting = false;
  for (let frame = 0; frame < 720 && elapsed < motion.duration; frame++) {
    const time = Math.min(motion.duration, elapsed + tick);
    const next = motion.poseAt(time);
    const ahead = motion.poseAt(Math.min(motion.duration, time + 0.26));
    if (traffic.step(tick, player, next, ahead)) {
      elapsed = time;
      player = next;
      waited = 0;
    } else {
      waited += tick;
    }
    for (const { id, position } of traffic.vehicles) {
      if (waited > 0.65 && position.y === 730 && !seen.has(id)) {
        enteredWhileWaiting = true;
      }
      seen.add(id);
    }
    requireClearance(player, traffic.vehicles);
  }
  expect(enteredWhileWaiting).toBe(true);
  expect(player.position.x).toBe(40);
});

const parking = {
  warehouse: { edgeId: "emx5ydes5pziq7", t: 0.28 },
  pavel: { edgeId: "emx5y8u7e2ihkn", t: 0.88 },
  store: { edgeId: "emx5ycko3kvypz", t: 0.87 },
  oksana: { edgeId: "emx5yfrd5pafw0", t: 0.28 },
  tamara: { edgeId: "emx5ymztba818c", t: 0.56 },
  lera: { edgeId: "emx5zn3y19w68n", t: 0.48 },
  ruslan: { edgeId: "emx5y4ttr9pr5s", t: 0.85 },
  detour: { edgeId: "emx5y2qwu6052j", t: 0.25 },
} satisfies Record<string, Parking>;

const realDrives = [
  {
    name: "От магазина к Лере",
    from: parking.store,
    to: parking.lera,
    seed: 2263597782,
  },
  {
    name: "От склада к Павлу",
    from: parking.warehouse,
    to: parking.pavel,
    seed: 17,
  },
];

for (const { name, from, to, seed } of realDrives) {
  test(`${name} можно доехать после остановки в плотном потоке`, () => {
    const graph = createRoadGraph(roadNetwork);
    const turnZones = roadNetwork.nodes
      .filter(({ id }) => id === "n57")
      .map((center) => ({ center, maxSetback: 50 }));
    const traffic = createCityTraffic(
      createTrafficRoutes(
        graph,
        worldHeight,
        turnZones,
        Object.values(parking),
      ),
      worldHeight,
      8,
      randomSequence(seed),
    );
    const route = graph.findRoute(from, to);
    if (!route) throw new Error("Нет проезда между парковками");
    const drivingRoute = roundIntersections(
      applyArterialLanes(route, worldHeight),
      worldHeight,
      turnZones,
    );
    const motion = createMotion(drivingRoute.segments);
    if (!motion) throw new Error("У рейса нет траектории");

    let elapsed = 0;
    let player = motion.poseAt(0);
    for (let frame = 0; frame < 8 / tick; frame++) {
      traffic.step(tick, player, player);
      requireClearance(player, traffic.vehicles);
    }
    let paused = false;
    const maxTrafficDelay = 5;
    const budgetFrames = Math.ceil((motion.duration + maxTrafficDelay) / tick);
    for (
      let frame = 0;
      frame < budgetFrames && elapsed < motion.duration;
      frame++
    ) {
      if (!paused && elapsed > motion.duration * 0.43) {
        paused = true;
        for (let stop = 0; stop < 2 / tick; stop++) {
          traffic.step(tick, player, player);
          requireClearance(player, traffic.vehicles);
        }
      }
      const time = Math.min(motion.duration, elapsed + tick);
      const next = motion.poseAt(time);
      const ahead = motion.poseAt(Math.min(motion.duration, time + 0.26));
      if (traffic.step(tick, player, next, ahead)) {
        elapsed = time;
        player = next;
      }
      requireClearance(player, traffic.vehicles);
    }
    expect(
      elapsed,
      `Ожидание в потоке превысило ${maxTrafficDelay} секунд`,
    ).toBe(motion.duration);
    expect(paused).toBe(true);
    expect(player.position).toEqual(graph.pointAt(to));
    expect(motion.minutesAt(elapsed)).toBeCloseTo(route.minutes);
  });
}

test("после визита к Руслану фургон доезжает до склада в плотном потоке", () => {
  const graph = createRoadGraph(roadNetwork);
  const turnZones = roadNetwork.nodes
    .filter(({ id }) => id === "n57")
    .map((center) => ({ center, maxSetback: 50 }));
  const traffic = createCityTraffic(
    createTrafficRoutes(graph, worldHeight, turnZones, Object.values(parking)),
    worldHeight,
    8,
    randomSequence(77),
  );
  const start = graph.pointAt(parking.warehouse);
  if (!start) throw new Error("Не найдена парковка склада");
  let player = { position: start, angle: 0 };

  const idle = (duration: number) => {
    for (let time = 0; time < duration; time += tick) {
      traffic.step(tick, player, player);
      requireClearance(player, traffic.vehicles);
    }
  };
  const drive = (from: Parking, to: Parking) => {
    const route = graph.findRoute(from, to);
    if (!route) throw new Error("Нет проезда между парковками");
    const driving = roundIntersections(
      applyArterialLanes(route, worldHeight),
      worldHeight,
      turnZones,
    );
    const motion = createMotion(driving.segments, worldHeight);
    if (!motion) throw new Error("У рейса нет траектории");

    let elapsed = 0;
    let waiting = 0;
    while (elapsed < motion.duration) {
      const time = Math.min(motion.duration, elapsed + tick);
      const next = motion.poseAt(time);
      const ahead = motion.poseAt(Math.min(motion.duration, time + 0.26));
      if (traffic.step(tick, player, next, ahead)) {
        elapsed = time;
        player = next;
        waiting = 0;
      } else {
        waiting += tick;
        if (waiting > 5) throw new Error("Фургон застрял в потоке");
      }
      requireClearance(player, traffic.vehicles);
    }
    expect(player.position).toEqual(graph.pointAt(to));
    expect(motion.minutesAt(elapsed)).toBeCloseTo(route.minutes);
  };

  idle(8);
  drive(parking.warehouse, parking.ruslan);
  idle(1.6);
  drive(parking.ruslan, parking.warehouse);
});
