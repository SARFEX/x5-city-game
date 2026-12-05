import type { DrivingRoute, DrivingSegment } from "../city/intersections";
import type { Point } from "../city/navigation";

interface MotionEdge {
  segmentIndex: number;
  endPointIndex: number;
  from: Point;
  to: Point;
  length: number;
  speedLimit: number;
  minutesBeforeSegment: number;
}

interface MotionStep extends MotionEdge {
  start: number;
  end: number;
  entrySpeed: number;
  exitSpeed: number;
  peakSpeed: number;
  accelerationTime: number;
  cruiseEndTime: number;
}

export const brakingDuration = 0.2;
const animationSpeed = 0.8;
// Scale acceleration with speed squared so cars still accelerate over the same distance.
const acceleration = 95 * animationSpeed ** 2;
const deceleration = 135 * animationSpeed ** 2;
const headingSample = 0.14 / animationSpeed;

export function brakingTravelTime(elapsed: number): number {
  const progress = Math.min(elapsed / brakingDuration, 1);
  // Integrate speed as it falls linearly from full speed to zero.
  return (brakingDuration / 2) * progress * (2 - progress);
}

export function nearestCarFrame(
  frames: readonly { screenAngle: number }[],
  angle: number,
): number {
  const distance = (heading: number) =>
    Math.abs(((angle - heading + 540) % 360) - 180);
  let best = 0;
  for (let i = 1; i < frames.length; i++) {
    if (distance(frames[i].screenAngle) < distance(frames[best].screenAngle)) {
      best = i;
    }
  }
  return best;
}

function bend(from: Point, corner: Point, to: Point): number {
  const first = Math.atan2(corner.y - from.y, corner.x - from.x);
  const second = Math.atan2(to.y - corner.y, to.x - corner.x);
  return Math.abs(
    Math.atan2(Math.sin(second - first), Math.cos(second - first)),
  );
}

function travelSpeed({ kind, maneuver }: DrivingSegment): number {
  if (maneuver) return kind === "arterial" ? 55 : 33;
  return kind === "arterial" ? 110 : 55;
}

function perspectiveSpeed(y: number, worldHeight: number): number {
  const depth = Math.max(0, Math.min(1, y / (worldHeight * 0.55)));
  return 0.72 + 0.28 * depth * depth * (3 - 2 * depth);
}

function segmentMinutes(segment: DrivingSegment): number {
  return segment.minutesAtPoints?.at(-1) ?? 0;
}

function fractionAt(step: MotionStep, time: number): number {
  const elapsed = time - step.start;
  if (elapsed <= 0) return 0;
  if (time >= step.end) return 1;

  if (elapsed <= step.accelerationTime) {
    return (
      ((step.entrySpeed + (acceleration * elapsed) / 2) * elapsed) / step.length
    );
  }
  const remaining = step.end - time;
  if (elapsed >= step.cruiseEndTime) {
    return (
      1 -
      ((step.exitSpeed + (deceleration * remaining) / 2) * remaining) /
        step.length
    );
  }
  const accelerated =
    ((step.entrySpeed + step.peakSpeed) * step.accelerationTime) / 2;
  return (
    (accelerated + (elapsed - step.accelerationTime) * step.peakSpeed) /
    step.length
  );
}

function pointAt(step: MotionStep, fraction: number): Point {
  if (fraction === 0) return step.from;
  if (fraction === 1) return step.to;
  return {
    x: step.from.x + (step.to.x - step.from.x) * fraction,
    y: step.from.y + (step.to.y - step.from.y) * fraction,
  };
}

export function createMotion(
  segments: readonly DrivingSegment[],
  worldHeight?: number,
  stopAtEnds = false,
) {
  const edges: MotionEdge[] = [];
  let totalMinutes = 0;

  for (const [index, segment] of segments.entries()) {
    const points = segment.points;
    const speed = travelSpeed(segment) * animationSpeed;
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1];
      const to = points[i];
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      if (length === 0) continue;
      const perspective = worldHeight
        ? perspectiveSpeed((from.y + to.y) / 2, worldHeight)
        : 1;
      edges.push({
        segmentIndex: index,
        endPointIndex: i,
        from,
        to,
        length,
        speedLimit: speed * perspective,
        minutesBeforeSegment: totalMinutes,
      });
    }
    totalMinutes += segmentMinutes(segment);
  }

  if (edges.length === 0) return null;

  const speeds = edges.map(({ from, speedLimit }, index) => {
    if (index === 0) return stopAtEnds ? 0 : speedLimit;
    const previous = edges[index - 1];
    const angle = bend(previous.from, from, edges[index].to);
    const slowdown = Math.max(0, angle - Math.PI / 12) / Math.PI;
    return Math.min(previous.speedLimit, speedLimit) / (1 + slowdown);
  });
  speeds.push(stopAtEnds ? 0 : edges[edges.length - 1].speedLimit);

  // Share each edge boundary speed and limit how quickly it can change over distance.
  for (const [index, { length }] of edges.entries()) {
    speeds[index + 1] = Math.min(
      speeds[index + 1],
      Math.sqrt(speeds[index] ** 2 + 2 * acceleration * length),
    );
  }
  for (let index = edges.length - 1; index >= 0; index--) {
    speeds[index] = Math.min(
      speeds[index],
      Math.sqrt(
        speeds[index + 1] ** 2 + 2 * deceleration * edges[index].length,
      ),
    );
  }

  let total = 0;
  const steps: MotionStep[] = edges.map((edge, index) => {
    const { length, speedLimit } = edge;
    const entrySpeed = speeds[index];
    const exitSpeed = speeds[index + 1];
    // On a short edge the acceleration and deceleration ramps meet before cruise.
    const reachablePeak = Math.sqrt(
      (2 * acceleration * deceleration * length +
        deceleration * entrySpeed ** 2 +
        acceleration * exitSpeed ** 2) /
        (acceleration + deceleration),
    );
    const peakSpeed = Math.max(
      entrySpeed,
      exitSpeed,
      Math.min(speedLimit, reachablePeak),
    );
    const accelerationTime = (peakSpeed - entrySpeed) / acceleration;
    const decelerationTime = (peakSpeed - exitSpeed) / deceleration;
    const accelerated = ((entrySpeed + peakSpeed) * accelerationTime) / 2;
    const decelerated = ((exitSpeed + peakSpeed) * decelerationTime) / 2;
    const cruiseTime =
      Math.max(0, length - accelerated - decelerated) / peakSpeed;
    const cruiseEndTime = accelerationTime + cruiseTime;
    const start = total;
    total += cruiseEndTime + decelerationTime;
    return {
      ...edge,
      start,
      end: total,
      entrySpeed,
      exitSpeed,
      peakSpeed,
      accelerationTime,
      cruiseEndTime,
    };
  });

  function stepAt(time: number): MotionStep {
    let start = 0;
    let end = steps.length - 1;
    while (start < end) {
      const middle = Math.floor((start + end) / 2);
      if (time <= steps[middle].end) end = middle;
      else start = middle + 1;
    }
    return steps[start];
  }

  function positionAt(time: number): Point {
    const step = stepAt(time);
    return pointAt(step, fractionAt(step, time));
  }

  function minutesInSegmentAt(step: MotionStep, fraction: number): number {
    const minutes = segments[step.segmentIndex].minutesAtPoints;
    if (!minutes) return 0;
    const start = minutes[step.endPointIndex - 1];
    const end = minutes[step.endPointIndex];
    return start + (end - start) * fraction;
  }

  return {
    duration: total,
    minutesAt(time: number) {
      if (time <= 0) return 0;
      if (time >= total) return totalMinutes;
      const step = stepAt(time);
      return (
        step.minutesBeforeSegment +
        minutesInSegmentAt(step, fractionAt(step, time))
      );
    },
    remainingAt(time: number): DrivingRoute {
      if (time <= 0) return { minutes: totalMinutes, segments };
      if (time >= total) return { minutes: 0, segments: [] };

      const step = stepAt(time);
      const fraction = fractionAt(step, time);
      const segment = segments[step.segmentIndex];
      const remaining = segments.slice(step.segmentIndex + 1);
      const firstUnusedPoint =
        fraction === 1 ? step.endPointIndex + 1 : step.endPointIndex;
      if (firstUnusedPoint < segment.points.length) {
        const trimmed: DrivingSegment = {
          ...segment,
          points: [
            pointAt(step, fraction),
            ...segment.points.slice(firstUnusedPoint),
          ],
        };
        if (segment.minutesAtPoints) {
          const minutes = minutesInSegmentAt(step, fraction);
          trimmed.minutesAtPoints = [
            0,
            ...segment.minutesAtPoints
              .slice(firstUnusedPoint)
              .map((sample) => sample - minutes),
          ];
        }
        remaining.unshift(trimmed);
      }
      return {
        minutes: remaining.reduce(
          (sum, segment) => sum + segmentMinutes(segment),
          0,
        ),
        segments: remaining,
      };
    },
    poseAt(time: number) {
      const before = positionAt(time - headingSample);
      const after = positionAt(time + headingSample);
      return {
        position: positionAt(time),
        angle:
          (Math.atan2(after.y - before.y, after.x - before.x) * 180) / Math.PI,
      };
    },
  };
}
