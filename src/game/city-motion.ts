import type { DrivingRoute, DrivingSegment } from "../city/intersections";
import type { Point } from "../city/navigation";

interface MotionStep {
  segmentIndex: number;
  endPointIndex: number;
  from: Point;
  to: Point;
  start: number;
  end: number;
  minutesBeforeSegment: number;
}

export const brakingDuration = 0.2;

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
  return Math.max(
    0,
    Math.min(1, (time - step.start) / (step.end - step.start)),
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
) {
  const steps: MotionStep[] = [];
  let total = 0;
  let totalMinutes = 0;

  for (const [index, segment] of segments.entries()) {
    const points = segment.points;
    const previousSegment = segments[index - 1];
    const followingSegment = segments[index + 1];
    const previous = previousSegment?.points.at(-2);
    const following = followingSegment?.points[1];
    const entryBend = previous ? bend(previous, points[0], points[1]) : 0;
    const exitBend = following
      ? bend(points[points.length - 2], points[points.length - 1], following)
      : 0;
    const speed = travelSpeed(segment);
    const entrySlowdown = previousSegment?.maneuver
      ? speed / travelSpeed(previousSegment) - 1
      : entryBend / Math.PI;
    const exitSlowdown = followingSegment?.maneuver
      ? speed / travelSpeed(followingSegment) - 1
      : exitBend / Math.PI;
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1];
      const to = points[i];
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      if (length === 0) continue;
      const slowdown =
        entrySlowdown * Math.max(0, 1 - (i - 1) / 4) +
        exitSlowdown * Math.max(0, 1 - (points.length - 1 - i) / 4);
      const perspective = worldHeight
        ? perspectiveSpeed((from.y + to.y) / 2, worldHeight)
        : 1;
      const duration = (length / (speed * perspective)) * (1 + slowdown);
      const start = total;
      total += duration;
      steps.push({
        segmentIndex: index,
        endPointIndex: i,
        from,
        to,
        start,
        end: total,
        minutesBeforeSegment: totalMinutes,
      });
    }
    totalMinutes += segmentMinutes(segment);
  }

  if (steps.length === 0) return null;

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
      const before = positionAt(time - 0.14);
      const after = positionAt(time + 0.14);
      return {
        position: positionAt(time),
        angle:
          (Math.atan2(after.y - before.y, after.x - before.x) * 180) / Math.PI,
      };
    },
  };
}
