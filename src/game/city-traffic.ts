import type { DrivingRoute } from "../city/intersections";
import type { Point } from "../city/navigation";
import type { TrafficRegion, TrafficRoute } from "../city/traffic-routes";
import { createMotion } from "./city-motion";

export interface VehiclePose {
  position: Point;
  angle: number;
}

interface TrafficVehicle extends VehiclePose {
  id: number;
  model: number;
  path: TrafficPath;
  elapsed: number;
  pace: number;
  cruise: number;
  backingUp: boolean;
  retreatTo: number;
  yieldingToPlayer: boolean;
  yieldingTo: TrafficVehicle | null;
  fadeRemaining: number | null;
}

interface TrafficPath {
  index: number;
  motion: NonNullable<ReturnType<typeof createMotion>>;
  entrance: Envelope;
  lanes: Map<string, LaneSample[]> | null;
}

interface Envelope {
  hull: readonly Point[];
  radius: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface LaneSample {
  shape: Envelope;
  heading: Point;
}

const projectionY = 0.62;
const laneCellSize = 32;
const trafficLimit = 12;
const headway = 0.36;
const yieldDelay = 0.65;
const blockedTripLimit = 3.5;
const regionalRotation = ["north", "center", "west", "center", null] as const;
export const trafficCarScale = 0.78;
export const trafficFadeDuration = 0.3;

export function vehicleScale(point: Point, worldHeight: number): number {
  const depth = Math.max(0, Math.min(1, point.y / worldHeight));
  return 0.09 + depth * 0.075;
}

function subtract(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y };
}

function dot(a: Point, b: Point): number {
  return a.x * b.x + a.y * b.y;
}

function cross(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function convexHull(points: Point[]): Point[] {
  const sorted = points.sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (ordered: Point[]) => {
    const side: Point[] = [];
    for (const point of ordered) {
      while (
        side.length > 1 &&
        cross(side[side.length - 2], side[side.length - 1], point) <= 0
      ) {
        side.pop();
      }
      side.push(point);
    }
    return side.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

function axis(pose: VehiclePose, worldHeight: number, relativeScale: number) {
  const radians = (pose.angle * Math.PI) / 180;
  const forward = { x: Math.cos(radians), y: Math.sin(radians) / projectionY };
  const length = Math.hypot(forward.x, forward.y);
  const heading = { x: forward.x / length, y: forward.y / length };
  const center = { x: pose.position.x, y: pose.position.y / projectionY };
  const scale = vehicleScale(pose.position, worldHeight) * relativeScale;
  const halfSpine = 74 * scale;
  return {
    center,
    heading,
    radius: 43 * scale,
    halfSpine,
    a: {
      x: center.x - heading.x * halfSpine,
      y: center.y - heading.y * halfSpine,
    },
    b: {
      x: center.x + heading.x * halfSpine,
      y: center.y + heading.y * halfSpine,
    },
  };
}

function sweptShape(
  from: VehiclePose,
  to: VehiclePose,
  worldHeight: number,
  relativeScale = 1,
): Envelope {
  const start = axis(from, worldHeight, relativeScale);
  const end = from === to ? start : axis(to, worldHeight, relativeScale);
  const hull =
    from === to
      ? [start.a, start.b]
      : convexHull([start.a, start.b, end.a, end.b]);
  // Bound how far each rotating endpoint can deviate from its chord. The
  // interpolation error is at most one eighth of its peak second derivative.
  const angle = Math.acos(
    Math.min(1, Math.abs(dot(start.heading, end.heading))),
  );
  const rotationMargin =
    (Math.max(start.halfSpine, end.halfSpine) * angle ** 2 +
      2 * Math.abs(start.halfSpine - end.halfSpine) * angle) /
    8;
  const radius = Math.max(start.radius, end.radius) + rotationMargin;
  return {
    hull,
    radius,
    left: Math.min(...hull.map(({ x }) => x)) - radius,
    right: Math.max(...hull.map(({ x }) => x)) + radius,
    top: Math.min(...hull.map(({ y }) => y)) - radius,
    bottom: Math.max(...hull.map(({ y }) => y)) + radius,
  };
}

function nearSegment(
  point: Point,
  start: Point,
  end: Point,
  radiusSquared: number,
) {
  const direction = subtract(end, start);
  const offset = subtract(point, start);
  const lengthSquared = dot(direction, direction);
  if (lengthSquared === 0) return dot(offset, offset) < radiusSquared;
  const fraction = Math.max(
    0,
    Math.min(1, dot(offset, direction) / lengthSquared),
  );
  const x = offset.x - direction.x * fraction;
  const y = offset.y - direction.y * fraction;
  return x * x + y * y < radiusSquared;
}

function contains(hull: readonly Point[], point: Point): boolean {
  return (
    hull.length > 2 &&
    hull.every(
      (node, i) => cross(node, hull[(i + 1) % hull.length], point) >= 0,
    )
  );
}

function overlap(a: Envelope, b: Envelope): boolean {
  if (
    a.right < b.left ||
    a.left > b.right ||
    a.bottom < b.top ||
    a.top > b.bottom
  )
    return false;
  if (contains(a.hull, b.hull[0]) || contains(b.hull, a.hull[0])) return true;
  const radiusSquared = (a.radius + b.radius) ** 2;
  for (const [i, start] of a.hull.entries()) {
    const end = a.hull[(i + 1) % a.hull.length];
    for (const [j, otherStart] of b.hull.entries()) {
      const otherEnd = b.hull[(j + 1) % b.hull.length];
      if (
        (cross(start, end, otherStart) * cross(start, end, otherEnd) < 0 &&
          cross(otherStart, otherEnd, start) *
            cross(otherStart, otherEnd, end) <
            0) ||
        nearSegment(start, otherStart, otherEnd, radiusSquared) ||
        nearSegment(otherStart, start, end, radiusSquared)
      )
        return true;
    }
  }
  return false;
}

export function vehiclesOverlap(
  a: VehiclePose,
  b: VehiclePose,
  worldHeight: number,
  scaleA = 1,
  scaleB = 1,
): boolean {
  return overlap(
    sweptShape(a, a, worldHeight, scaleA),
    sweptShape(b, b, worldHeight, scaleB),
  );
}

function laneSamples(motion: TrafficPath["motion"], worldHeight: number) {
  const lanes = new Map<string, LaneSample[]>();
  const sampleCount = Math.ceil(motion.duration / 0.11);
  for (let index = 0; index <= sampleCount; index++) {
    const pose = motion.poseAt((index / sampleCount) * motion.duration);
    const shape = sweptShape(pose, pose, worldHeight, trafficCarScale);
    const { heading } = axis(pose, worldHeight, trafficCarScale);
    for (
      let x = Math.floor(shape.left / laneCellSize);
      x <= Math.floor(shape.right / laneCellSize);
      x++
    ) {
      for (
        let y = Math.floor(shape.top / laneCellSize);
        y <= Math.floor(shape.bottom / laneCellSize);
        y++
      ) {
        const key = `${x},${y}`;
        const cell = lanes.get(key) ?? [];
        if (!lanes.has(key)) lanes.set(key, cell);
        cell.push({ shape, heading });
      }
    }
  }
  return lanes;
}

function hasOneLaneHeadOn(
  a: Map<string, LaneSample[]>,
  b: Map<string, LaneSample[]>,
): boolean {
  for (const [key, aSamples] of a) {
    const bSamples = b.get(key);
    if (!bSamples) continue;
    if (
      aSamples.some((aSample) =>
        bSamples.some(
          (bSample) =>
            dot(aSample.heading, bSample.heading) < -0.85 &&
            overlap(aSample.shape, bSample.shape),
        ),
      )
    )
      return true;
  }
  return false;
}

function isInBlockingCycle(start: number, blockedBy: readonly number[]) {
  let next = blockedBy[start];
  for (let visited = 0; next >= 0 && visited < blockedBy.length; visited++) {
    if (next === start) return true;
    next = blockedBy[next];
  }
  return false;
}

export function createCityTraffic(
  routes: readonly (DrivingRoute & Partial<Pick<TrafficRoute, "regions">>)[],
  worldHeight: number,
  modelCount: number,
  random = Math.random,
) {
  const paths: TrafficPath[] = routes.flatMap((route, index) => {
    const motion = createMotion(route.segments, worldHeight);
    if (!motion) return [];
    const pose = motion.poseAt(0);
    const entrance = sweptShape(pose, pose, worldHeight, trafficCarScale);
    return [{ index, motion, entrance, lanes: null }];
  });
  const regionalPaths = new Map<TrafficRegion, TrafficPath[]>(
    [...new Set(regionalRotation.filter((region) => region !== null))].map(
      (region) => [
        region,
        paths.filter(({ index }) => routes[index].regions?.includes(region)),
      ],
    ),
  );
  let vehicles: TrafficVehicle[] = [];
  let nextId = 0;
  let nextSpawn = 0.25;
  let spawnSlot = 0;
  let playerWait = 0;
  let gridlockWait = 0;
  const incompatible = new Map<string, boolean>();

  function opposingRoute(a: TrafficPath, b: TrafficPath): boolean {
    if (a === b) return false;
    const key = `${Math.min(a.index, b.index)},${Math.max(a.index, b.index)}`;
    const cached = incompatible.get(key);
    if (cached !== undefined) return cached;
    a.lanes ??= laneSamples(a.motion, worldHeight);
    b.lanes ??= laneSamples(b.motion, worldHeight);
    const conflicts = hasOneLaneHeadOn(a.lanes, b.lanes);
    incompatible.set(key, conflicts);
    return conflicts;
  }

  function spawn(player: Envelope, occupied: readonly Envelope[]) {
    if (vehicles.length >= trafficLimit) return;
    const region = regionalRotation[spawnSlot];
    const preferred = region ? regionalPaths.get(region) : undefined;
    if (
      (preferred?.length && spawnFrom(preferred, player, occupied)) ||
      spawnFrom(paths, player, occupied)
    ) {
      spawnSlot = (spawnSlot + 1) % regionalRotation.length;
    }
  }

  function spawnFrom(
    candidates: readonly TrafficPath[],
    player: Envelope,
    occupied: readonly Envelope[],
  ): boolean {
    const first = Math.floor(random() * candidates.length);
    for (let offset = 0; offset < candidates.length; offset++) {
      const path = candidates[(first + offset) % candidates.length];
      if (
        overlap(path.entrance, player) ||
        occupied.some((shape) => overlap(path.entrance, shape)) ||
        vehicles.some(
          (vehicle) =>
            opposingRoute(vehicle.path, path) ||
            (vehicle.backingUp &&
              overlap(vehicle.path.entrance, path.entrance)),
        )
      )
        continue;
      vehicles.push({
        ...path.motion.poseAt(0),
        id: nextId++,
        model: Math.floor(random() * modelCount),
        path,
        elapsed: 0,
        pace: 0.48,
        cruise: 0.72 + random() * 0.35,
        backingUp: false,
        retreatTo: 0,
        yieldingToPlayer: false,
        yieldingTo: null,
        fadeRemaining: null,
      });
      return true;
    }
    return false;
  }

  return {
    get vehicles(): readonly (VehiclePose & {
      id: number;
      model: number;
      fadeRemaining: number | null;
    })[] {
      return vehicles;
    },
    reset() {
      vehicles = [];
      nextSpawn = 0.25;
      spawnSlot = 0;
      playerWait = 0;
      gridlockWait = 0;
    },
    /**
     * Advance one short simulation tick. The player supplies the next pose of
     * its current drive, with game time advancing only when the move is accepted.
     */
    step(
      delta: number,
      playerFrom: VehiclePose,
      playerTo: VehiclePose,
      playerAhead?: VehiclePose,
    ): boolean {
      if (paths.length === 0 || modelCount === 0) return true;
      const occupied = vehicles.map((vehicle) =>
        sweptShape(vehicle, vehicle, worldHeight, trafficCarScale),
      );
      const wanted = sweptShape(playerFrom, playerTo, worldHeight);
      const approach = playerAhead
        ? sweptShape(playerFrom, playerAhead, worldHeight)
        : wanted;
      const immediateBlocker = occupied.findIndex((shape) =>
        overlap(shape, wanted),
      );
      let blockerIndex = immediateBlocker;
      if (blockerIndex < 0 && playerAhead) {
        const direction = subtract(playerAhead.position, playerFrom.position);
        blockerIndex = occupied.findIndex(
          (shape, index) =>
            dot(
              direction,
              subtract(vehicles[index].position, playerFrom.position),
            ) > 0 && overlap(shape, approach),
        );
      }
      playerWait = blockerIndex < 0 ? 0 : playerWait + delta;
      // After a prolonged wait, only an occupied next step can stop the player.
      // A conservative lookahead around a tight bend can hold otherwise safe moves.
      const playerClear =
        blockerIndex < 0 ||
        (immediateBlocker < 0 && playerWait >= blockedTripLimit);
      const player = playerClear
        ? wanted
        : sweptShape(playerFrom, playerFrom, worldHeight);
      if (immediateBlocker >= 0 && playerWait >= blockedTripLimit) {
        // The NPC stays solid until the fade ends, so recovery cannot overlap cars.
        vehicles[immediateBlocker].fadeRemaining ??= trafficFadeDuration;
      }

      const blockedBy = vehicles.map(() => -1);
      for (const [index, vehicle] of vehicles.entries()) {
        if (vehicle.fadeRemaining !== null) {
          vehicle.fadeRemaining -= delta;
          continue;
        }
        const { motion } = vehicle.path;
        const hitsTraffic = (shape: Envelope) =>
          occupied.some(
            (other, otherIndex) =>
              otherIndex !== index && overlap(shape, other),
          );
        const at = (ahead: number) =>
          motion.poseAt(
            Math.min(motion.duration, Math.max(0, vehicle.elapsed + ahead)),
          );
        const sweptTo = (ahead: number) =>
          sweptShape(vehicle, at(ahead), worldHeight, trafficCarScale);
        const isClear = (ahead: number) => {
          const shape = sweptTo(ahead);
          return !overlap(shape, player) && !hitsTraffic(shape);
        };
        const target = vehicle.cruise * headway;
        if (
          blockerIndex === index &&
          !playerClear &&
          playerWait >= yieldDelay &&
          !vehicle.yieldingToPlayer &&
          overlap(sweptTo(target), player)
        ) {
          vehicle.backingUp = true;
          vehicle.retreatTo = vehicle.elapsed;
          vehicle.yieldingToPlayer = true;
        }
        const headwayClear = isClear(target);
        const stepAhead = vehicle.cruise * delta;
        const retreatStep = -0.15 * delta;
        if (
          vehicle.backingUp &&
          !vehicle.yieldingTo?.backingUp &&
          (((!vehicle.yieldingToPlayer ||
            !overlap(occupied[index], approach)) &&
            vehicle.elapsed <= vehicle.retreatTo &&
            headwayClear) ||
            (!vehicle.yieldingToPlayer &&
              !isClear(retreatStep) &&
              isClear(stepAhead)))
        ) {
          vehicle.backingUp = false;
          vehicle.yieldingToPlayer = false;
          vehicle.yieldingTo = null;
          vehicle.pace = Math.max(0, vehicle.pace);
        }
        const room = headwayClear ? 1 : isClear(target / 2) ? 0.55 : 0.18;
        const desired = vehicle.backingUp ? -0.34 : vehicle.cruise * room;
        vehicle.pace += Math.max(
          -4 * delta,
          Math.min(2.2 * delta, desired - vehicle.pace),
        );
        let advance = vehicle.pace * delta;
        if (!isClear(advance)) {
          const attempted = sweptTo(advance);
          blockedBy[index] = occupied.findIndex(
            (shape, other) => other !== index && overlap(shape, attempted),
          );
          if (vehicle.pace > 0) vehicle.pace = 0;
          advance = 0;
          if (vehicle.backingUp) {
            if (isClear(retreatStep)) advance = retreatStep;
            else {
              // A follower on the same lane may have queued too close for
              // the first car to back out. It backs up in turn.
              const from = axis(vehicle, worldHeight, trafficCarScale);
              const shape = sweptTo(retreatStep);
              for (const [otherIndex, other] of vehicles.entries()) {
                if (
                  other === vehicle ||
                  other.backingUp ||
                  !overlap(shape, occupied[otherIndex])
                )
                  continue;
                const to = axis(other, worldHeight, trafficCarScale);
                if (
                  dot(subtract(to.center, from.center), from.heading) < 0 &&
                  dot(to.heading, from.heading) > 0.6
                ) {
                  other.backingUp = true;
                  other.retreatTo = other.elapsed;
                  other.yieldingTo = vehicle;
                }
              }
            }
          }
        }
        if (advance === 0) continue;
        blockedBy[index] = -1;
        const pose = at(advance);
        occupied[index] = sweptShape(
          vehicle,
          pose,
          worldHeight,
          trafficCarScale,
        );
        vehicle.elapsed = Math.min(
          motion.duration,
          Math.max(0, vehicle.elapsed + advance),
        );
        vehicle.position = pose.position;
        vehicle.angle = pose.angle;
      }

      const cycle = vehicles.filter((_, index) =>
        isInBlockingCycle(index, blockedBy),
      );
      gridlockWait = cycle.length ? gridlockWait + delta : 0;
      if (gridlockWait >= 0.35) {
        const candidates = cycle.filter((vehicle) => !vehicle.backingUp);
        const freeToReverse = candidates.find((vehicle) => {
          const pose = vehicle.path.motion.poseAt(
            Math.max(0, vehicle.elapsed - 0.08),
          );
          const shape = sweptShape(vehicle, pose, worldHeight, trafficCarScale);
          return (
            !overlap(shape, player) &&
            !occupied.some(
              (other, index) =>
                vehicles[index] !== vehicle && overlap(shape, other),
            )
          );
        });
        const yielding = freeToReverse ?? candidates[0];
        if (yielding) {
          // A momentarily clear forward path can still leave the junction
          // blocked. Back far enough for the other car to finish its turn.
          yielding.backingUp = true;
          yielding.retreatTo = Math.max(0, yielding.elapsed - 0.32);
        }
        gridlockWait = 0;
      }

      vehicles = vehicles.filter((vehicle) => {
        const { elapsed, path, backingUp, fadeRemaining } = vehicle;
        if (
          (fadeRemaining === null || fadeRemaining > 0) &&
          elapsed < path.motion.duration &&
          !(backingUp && elapsed === 0)
        )
          return true;
        vehicle.backingUp = false;
        return false;
      });
      nextSpawn -= delta;
      if (nextSpawn <= 0) {
        spawn(player, occupied);
        nextSpawn = 0.52 + random() * 0.56;
      }
      return playerClear;
    },
  };
}
