import Phaser from "phaser";
import {
  type CityStop,
  carFrames,
  cityAssets,
  stops,
  trafficCarUrls,
  wideTurnZones,
  world,
} from "../city/city-data";
import type { DrivingRoute } from "../city/intersections";
import type { Point, RoadSegment, Route } from "../city/navigation";
import type { TrafficRoute } from "../city/traffic-routes";
import {
  brakingDuration,
  brakingTravelTime,
  createMotion,
  nearestCarFrame,
} from "./city-motion";
import { cityDepth, planOcclusion } from "./city-occlusion";
import { createOcclusionAtlas } from "./city-occlusion-atlas";
import {
  createCityTraffic,
  trafficCarScale,
  trafficFadeDuration,
  vehicleScale,
} from "./city-traffic";
import { orders, type Shift } from "./shift";

interface CitySceneOptions {
  roads: readonly RoadSegment[];
  trafficRoutes: readonly TrafficRoute[];
  start: Point;
  onReady: () => void;
  onSelect: (stop: CityStop) => void;
  onLoadError: () => void;
}

export interface DriveStop {
  spentMinutes: number;
  position: Point;
  remaining: DrivingRoute;
}

interface DriveCallbacks {
  onTime: (spentMinutes: number) => void;
  onArrival: () => void;
  onStop: (stop: DriveStop) => void;
}

interface Drive {
  motion: NonNullable<ReturnType<typeof createMotion>>;
  callbacks: DriveCallbacks;
  minutes: number;
  elapsed: number;
  pace: number;
  braking: { elapsed: number; pace: number } | null;
}

interface CanvasPointer {
  origin: Point;
  point: Point;
  dragged: boolean;
}

interface ZoomFocus {
  world: Point;
  viewport: Point;
}

interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const mapKey = "city-map";
const overlayKey = "city-overlay";
const overlayMaskKey = "city-overlay-mask";
const carKey = "city-car";
const trafficAtlases = trafficCarUrls.map((url, index) => ({
  key: `traffic-car-${index}`,
  url,
}));
const routeFadeDuration = 220;
const locatorDuration = 1250;
const locatorFadeDuration = 250;
const initialZoomFactor = 1.65;
const markerPaper = 0xfffdf7;
const markerInk = 0x213c30;
const markerAccent = 0xd7ff85;
const markerComplete = 0x237844;
const locatorRed = 0x862a25;
const stopHitRadius = 28;
const trafficStep = 1 / 60;
const trafficWarmupSeconds = 8;
const playerLookahead = 0.26;
const trafficRestartSeconds = 0.45;

function overlaps(a: Bounds, b: Bounds) {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

function stroke(
  graphics: Phaser.GameObjects.Graphics,
  points: readonly Point[],
) {
  if (points.length < 2) return;
  graphics.beginPath().moveTo(points[0].x, points[0].y);
  for (const { x, y } of points.slice(1)) graphics.lineTo(x, y);
  graphics.strokePath();
}

function drawStopMarker(
  graphics: Phaser.GameObjects.Graphics,
  stop: CityStop,
  occupied = false,
  completed = false,
) {
  const { id } = stop;
  const color =
    id === "warehouse" ? 0x23643d : id === "store" ? 0xcd2824 : 0x285e91;
  graphics.clear();
  if (occupied) {
    graphics
      .lineStyle(5, markerInk)
      .strokeCircle(0, 0, 21)
      .lineStyle(3, markerAccent)
      .strokeCircle(0, 0, 21);
  }
  graphics
    .fillStyle(0x1b2b24, 0.65)
    .fillTriangle(-10, 8, 10, 8, 0, 20)
    .fillCircle(0, 1, 15)
    .fillStyle(markerPaper)
    .fillTriangle(-10, 7, 10, 7, 0, 17)
    .fillCircle(0, 0, 14)
    .fillStyle(color)
    .fillTriangle(-8, 6, 8, 6, 0, 13)
    .fillCircle(0, 0, 11.5)
    .fillStyle(markerPaper);

  if (id === "warehouse") {
    graphics.fillRoundedRect(-6, -5, 12, 10, 1.5);
    graphics.fillStyle(color).fillRect(-1.5, -5, 3, 4);
  } else if (id === "store") {
    graphics.lineStyle(1.5, markerPaper);
    stroke(graphics, [
      { x: -3, y: -2 },
      { x: 0, y: -6 },
      { x: 3, y: -2 },
    ]);
    graphics.fillRoundedRect(-6, -2, 12, 7, 2);
  } else {
    graphics.fillTriangle(-7, 0, 7, 0, 0, -6).fillRect(-4, 0, 8, 5);
    graphics.fillStyle(color).fillRect(-1.25, 1, 2.5, 4);
  }

  if (completed) {
    graphics
      .fillStyle(markerPaper)
      .fillCircle(13, -12, 8.5)
      .fillStyle(markerComplete)
      .fillCircle(13, -12, 7)
      .lineStyle(2, markerPaper);
    stroke(graphics, [
      { x: 9.7, y: -12 },
      { x: 12, y: -9.7 },
      { x: 16.4, y: -14.3 },
    ]);
  }
}

export class CityScene extends Phaser.Scene {
  private car!: Phaser.GameObjects.Image;
  private locator!: Phaser.GameObjects.Graphics;
  private locatorUntil = 0;
  private readonly carBounds = new Phaser.Geom.Rectangle();
  private roadLines!: Phaser.GameObjects.Graphics;
  private routeLine!: Phaser.GameObjects.Graphics;
  private overlayBands: { image: Phaser.GameObjects.Image; bounds: Bounds }[] =
    [];
  private stopMarkers: {
    stop: CityStop;
    marker: Phaser.GameObjects.Graphics;
    order: (typeof orders)[number] | undefined;
    occupied: boolean;
    completed: boolean;
  }[] = [];
  private traffic: ReturnType<typeof createCityTraffic> | null = null;
  private trafficKeys: string[] = [];
  private readonly trafficImages = new Map<number, Phaser.GameObjects.Image>();
  private readonly pointers = new Map<number, CanvasPointer>();
  private position: Point;
  private heading = 0;
  private trip: Drive | null = null;
  private followsCar = true;
  private readonly reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  );
  private cameraTarget: { center: Point; zoom: number };
  private cameraDensity = 1;
  private followCenter: Point;
  private zoomFocus: ZoomFocus | null = null;

  constructor(private readonly options: CitySceneOptions) {
    super("city");
    this.position = options.start;
    this.cameraTarget = { center: options.start, zoom: 1 };
    this.followCenter = options.start;
  }

  preload() {
    this.load.image(mapKey, cityAssets.mapUrl);
    this.load.image(overlayMaskKey, cityAssets.overlayMaskUrl);
    this.load.image(carKey, cityAssets.carUrl);
    for (const { key, url } of trafficAtlases) this.load.image(key, url);
  }

  create() {
    if (
      !this.textures.exists(mapKey) ||
      !this.textures.exists(carKey) ||
      !this.createOverlay()
    ) {
      this.options.onLoadError();
      return;
    }

    this.add
      .image(0, 0, mapKey)
      .setOrigin(0)
      .setDisplaySize(world.width, world.height);
    this.routeLine = this.add.graphics().setDepth(1).setAlpha(0);

    this.trafficKeys = trafficAtlases
      .map(({ key }) => key)
      .filter((key) => this.textures.exists(key));
    for (const key of [carKey, ...this.trafficKeys]) {
      const atlas = this.textures.get(key);
      for (const [index, frame] of carFrames.entries()) {
        atlas.add(
          String(index),
          0,
          frame.x,
          frame.y,
          frame.width,
          frame.height,
        );
      }
    }
    this.car = this.add.image(
      this.position.x,
      this.position.y,
      carKey,
      "__BASE",
    );
    this.moveCar(this.position, 0);

    this.roadLines = this.add.graphics().setDepth(4).setVisible(false);
    for (const road of this.options.roads) {
      this.roadLines.lineStyle(
        2,
        road.kind === "arterial" ? 0x4fe6fb : 0xffc28d,
        0.88,
      );
      stroke(this.roadLines, road.points);
    }

    this.stopMarkers = stops.map((stop) => {
      const marker = this.add.graphics(stop.position).setDepth(5);
      drawStopMarker(marker, stop);
      return {
        stop,
        marker,
        order: orders.find(({ id }) => id === stop.id),
        occupied: false,
        completed: false,
      };
    });

    this.locator = this.add.graphics().setDepth(7);
    if (this.trafficKeys.length) {
      this.traffic = createCityTraffic(
        this.options.trafficRoutes,
        world.height,
        this.trafficKeys.length,
      );
      this.restartTraffic();
    }
    const camera = this.cameras.main;
    camera.setBounds(0, 0, world.width, world.height);
    this.cameraDensity = this.scale.displayScale.x;
    this.resetCameraZoom();
    this.updateCamera(0, true);
    this.updateOverlay();
    this.attachControls();
    this.options.onReady();
  }

  private createOverlay(): boolean {
    if (!this.textures.exists(overlayMaskKey)) return false;

    const map = this.textures.get(mapKey).getSourceImage();
    const mask = this.textures.get(overlayMaskKey).getSourceImage();
    if (
      !(map instanceof HTMLImageElement) ||
      !(mask instanceof HTMLImageElement) ||
      map.naturalWidth !== mask.naturalWidth ||
      map.naturalHeight !== mask.naturalHeight
    )
      return false;

    const canvas = document.createElement("canvas");
    canvas.width = map.naturalWidth;
    canvas.height = map.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return false;

    context.drawImage(mask, 0, 0);
    const alpha = context.getImageData(0, 0, canvas.width, canvas.height);
    const plan = planOcclusion(
      alpha,
      world,
      this.options.roads,
      wideTurnZones,
      carFrames,
    );
    const frames = createOcclusionAtlas(
      this.textures,
      overlayKey,
      map,
      alpha,
      plan,
    );
    if (!frames) return false;
    const scaleX = world.width / canvas.width;
    const scaleY = world.height / canvas.height;
    this.overlayBands = frames.map(
      ({ name, x, y, width, height, groundY }) => ({
        image: this.add
          .image(x * scaleX, y * scaleY, overlayKey, name)
          .setOrigin(0)
          .setScale(scaleX, scaleY)
          .setDepth(cityDepth(groundY, world.height)),
        bounds: {
          left: x * scaleX,
          right: (x + width) * scaleX,
          top: y * scaleY,
          bottom: (y + height) * scaleY,
        },
      }),
    );
    if (frames.length) {
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () =>
        this.textures.remove(overlayKey),
      );
    }
    this.textures.remove(overlayMaskKey);
    return true;
  }

  update(_time: number, delta: number) {
    if (!this.car) return;
    const seconds = delta / 1000;
    if (this.traffic) {
      const elapsed = Math.min(seconds, 0.1);
      const steps = Math.max(1, Math.ceil(elapsed / trafficStep));
      for (let i = 0; i < steps; i++)
        this.updateVehicles(elapsed / steps, this.traffic);
      this.renderTraffic();
    } else {
      this.updateVehicles(seconds, null);
    }
    this.updateCamera(delta);
    this.updateOverlay();
    this.drawLocator();
  }

  private updateOverlay() {
    const viewport = this.cameraBounds();
    // Outside vehicles and the route preview, an overlay would redraw identical map pixels.
    const coversRoute = this.routeLine.alpha > 0;
    const vehicles = coversRoute
      ? []
      : [this.car, ...this.trafficImages.values()].map((car) => {
          const left = car.x - car.displayOriginX * car.scaleX;
          const top = car.y - car.displayOriginY * car.scaleY;
          return {
            left,
            right: left + car.displayWidth,
            top,
            bottom: top + car.displayHeight,
            depth: car.depth,
          };
        });
    for (const { image, bounds } of this.overlayBands) {
      const visible =
        overlaps(bounds, viewport) &&
        (coversRoute ||
          vehicles.some(
            (car) => car.depth < image.depth && overlaps(bounds, car),
          ));
      if (visible !== image.visible) image.setVisible(visible);
    }
  }

  showRoute(route: Route | null) {
    const line = this.routeLine;
    this.tweens.killTweensOf(line);
    line.clear().setAlpha(route ? 1 : 0);
    if (!route) return;

    const points = route.segments.flatMap((segment) => segment.points);
    line.lineStyle(9, 0x193b30, 0.82);
    stroke(line, points);
    line.lineStyle(5, 0xcaff66, 0.95);
    stroke(line, points);
  }

  drive(route: DrivingRoute, callbacks: DriveCallbacks) {
    if (this.trip) return;
    this.resetCameraZoom();
    const motion = createMotion(route.segments, world.height, true);
    if (!motion) {
      this.followVehicle();
      callbacks.onTime(route.minutes);
      callbacks.onArrival();
      return;
    }
    this.trip = {
      motion,
      callbacks,
      minutes: route.minutes,
      elapsed: 0,
      pace: 1,
      braking: null,
    };
    const line = this.routeLine;
    if (this.reduceMotion.matches) {
      this.showRoute(null);
    } else if (line.alpha > 0) {
      this.tweens.add({
        targets: line,
        alpha: 0,
        duration: routeFadeDuration,
        ease: "Sine.easeInOut",
        onComplete: () => line.clear(),
      });
    }
    this.followVehicle();
    callbacks.onTime(0);
  }

  stopDrive(): boolean {
    const trip = this.trip;
    if (!trip || trip.braking) return false;
    trip.braking = { elapsed: 0, pace: trip.pace };
    return true;
  }

  zoomBy(factor: number) {
    const camera = this.cameras.main;
    this.zoomAround(factor, { x: camera.width / 2, y: camera.height / 2 });
  }

  focusCar() {
    if (this.followsCar) this.resetCameraZoom();
    this.followVehicle();
  }

  private resetCameraZoom() {
    this.cameraTarget.zoom = this.minimumZoom() * initialZoomFactor;
  }

  private followVehicle() {
    this.followsCar = true;
    this.zoomFocus = null;
    this.flashLocator();
  }

  private flashLocator() {
    this.locatorUntil = performance.now() + locatorDuration;
  }

  placeCar(position: Point, angle = 0) {
    this.moveCar(position, angle);
    this.followVehicle();
  }

  setStopProgress(current: Shift["at"], delivered: Shift["delivered"]) {
    for (const pin of this.stopMarkers) {
      const occupied = pin.stop.id === current;
      const completed = Boolean(
        pin.order && delivered[pin.order.id] === pin.order.boxes,
      );
      if (pin.occupied === occupied && pin.completed === completed) continue;
      pin.occupied = occupied;
      pin.completed = completed;
      drawStopMarker(pin.marker, pin.stop, occupied, completed);
    }
  }

  restartTraffic() {
    this.clearTraffic();
    if (!this.traffic) return;
    const pose = { position: this.position, angle: this.heading };
    for (let time = 0; time < trafficWarmupSeconds; time += trafficStep) {
      this.traffic.step(trafficStep, pose, pose);
    }
    this.renderTraffic();
  }

  setRoadsVisible(visible: boolean) {
    this.roadLines.setVisible(visible);
  }

  private updateVehicles(delta: number, traffic: CityScene["traffic"]) {
    const from = { position: this.position, angle: this.heading };
    const trip = this.trip;
    if (!trip) {
      traffic?.step(delta, from, from);
      return;
    }
    const { motion, callbacks, braking, pace } = trip;
    const rampTime = Math.min(delta, (1 - pace) * trafficRestartSeconds);
    const nextPace = Math.min(1, pace + delta / trafficRestartSeconds);
    // Integrate the recovery ramp so a frame that crosses cruise speed stays smooth.
    let advance = rampTime * (pace + nextPace) * 0.5 + (delta - rampTime);
    if (braking) {
      const before = brakingTravelTime(braking.elapsed);
      braking.elapsed += delta;
      advance = (brakingTravelTime(braking.elapsed) - before) * braking.pace;
    }
    const nextElapsed = Math.min(trip.elapsed + advance, motion.duration);
    const nextPose =
      nextElapsed === trip.elapsed ? from : motion.poseAt(nextElapsed);
    const ahead =
      traffic && !braking
        ? motion.poseAt(
            Math.min(motion.duration, nextElapsed + playerLookahead),
          )
        : undefined;
    if (!traffic || traffic.step(delta, from, nextPose, ahead)) {
      trip.elapsed = nextElapsed;
      trip.pace = nextPace;
      this.moveCar(nextPose.position, nextPose.angle);
    } else {
      trip.pace = 0;
    }

    if (trip.elapsed >= motion.duration) {
      this.arrive(trip);
      return;
    }

    const spentMinutes = motion.minutesAt(trip.elapsed);
    const stopped = braking && braking.elapsed >= brakingDuration;
    if (stopped) {
      this.trip = null;
      this.flashLocator();
    }
    callbacks.onTime(spentMinutes);
    if (stopped) {
      callbacks.onStop({
        spentMinutes,
        position: this.position,
        remaining: motion.remainingAt(trip.elapsed),
      });
    }
  }

  private arrive(trip: Drive) {
    const { position, angle } = trip.motion.poseAt(trip.motion.duration);
    this.moveCar(position, angle);
    this.trip = null;
    this.followVehicle();
    trip.callbacks.onTime(trip.minutes);
    trip.callbacks.onArrival();
  }

  private moveCar(position: Point, angle: number) {
    this.position = position;
    this.heading = angle;
    this.setCarPose(this.car, position, angle, 1);
  }

  private setCarPose(
    image: Phaser.GameObjects.Image,
    position: Point,
    angle: number,
    scale: number,
  ) {
    const best = nearestCarFrame(carFrames, angle);
    const frame = carFrames[best];
    const frameName = String(best);
    if (frameName !== image.frame.name) {
      image
        .setFrame(frameName)
        .setOrigin(frame.pivotX / frame.width, frame.pivotY / frame.height);
    }
    image
      .setPosition(position.x, position.y)
      .setScale(frame.scale * vehicleScale(position, world.height) * scale)
      .setDepth(cityDepth(position.y, world.height));
  }

  private renderTraffic() {
    const visible = new Set<number>();
    for (const { id, model, position, angle, fadeRemaining } of this.traffic
      ?.vehicles ?? []) {
      visible.add(id);
      let image = this.trafficImages.get(id);
      if (!image) {
        image = this.add.image(
          position.x,
          position.y,
          this.trafficKeys[model],
          "__BASE",
        );
        this.trafficImages.set(id, image);
      }
      this.setCarPose(image, position, angle, trafficCarScale);
      if (fadeRemaining !== null)
        image.setAlpha(fadeRemaining / trafficFadeDuration);
    }
    for (const [id, image] of this.trafficImages) {
      if (visible.has(id)) continue;
      image.destroy();
      this.trafficImages.delete(id);
    }
  }

  private clearTraffic() {
    this.traffic?.reset();
    for (const image of this.trafficImages.values()) image.destroy();
    this.trafficImages.clear();
  }

  private drawLocator() {
    const camera = this.cameras.main;
    const bounds = this.car.getBounds(this.carBounds);
    const center = { x: bounds.centerX, y: bounds.centerY };
    const unit = this.cameraDensity / camera.zoom;

    this.locator.clear();
    if (overlaps(bounds, this.cameraBounds())) {
      const opacity = Phaser.Math.Clamp(
        (this.locatorUntil - performance.now()) / locatorFadeDuration,
        0,
        1,
      );
      if (opacity === 0) return;
      const radius = Math.max(
        19 * unit,
        Math.hypot(bounds.width, bounds.height) / 2 + 5 * unit,
      );
      this.locator
        .lineStyle(4 * unit, markerInk, 0.95 * opacity)
        .strokeCircle(center.x, center.y, radius)
        .lineStyle(2 * unit, markerAccent, opacity)
        .strokeCircle(center.x, center.y, radius);
      return;
    }

    const screen = this.toScreen(center);
    // Intersect the direction to the vehicle with the area clear of the HUD.
    const density = this.cameraDensity;
    const inset = Math.min(24 * density, camera.width / 4);
    const top = Math.min(82 * density, camera.height * 0.35);
    const bottom =
      camera.height - Math.min(148 * density, camera.height * 0.35);
    const midX = camera.width / 2;
    const midY = (top + bottom) / 2;
    const dx = screen.x - midX;
    const dy = screen.y - midY;
    const edge = Math.min(
      (midX - inset) / Math.abs(dx),
      (bottom - top) / 2 / Math.abs(dy),
    );
    const marker = this.fromScreen({
      x: midX + dx * edge,
      y: midY + dy * edge,
    });
    const heading = Math.atan2(dy, dx);
    const alongX = Math.cos(heading) * unit;
    const alongY = Math.sin(heading) * unit;
    const arrowPoint = (along: number, across = 0): Point => ({
      x: marker.x + alongX * along - alongY * across,
      y: marker.y + alongY * along + alongX * across,
    });
    const tip = arrowPoint(8);
    this.locator
      .fillStyle(markerInk, 0.45)
      .fillCircle(marker.x, marker.y + 2 * unit, 18 * unit)
      .fillStyle(markerPaper)
      .fillCircle(marker.x, marker.y, 16 * unit)
      .lineStyle(2 * unit, locatorRed)
      .strokeCircle(marker.x, marker.y, 16 * unit)
      .lineStyle(2.4 * unit, locatorRed);
    stroke(this.locator, [arrowPoint(-7), tip]);
    stroke(this.locator, [arrowPoint(2, -5.5), tip, arrowPoint(2, 5.5)]);
  }

  private cameraBounds(): Bounds {
    const camera = this.cameras.main;
    const { x, y } = camera.midPoint;
    const halfWidth = camera.width / (2 * camera.zoom);
    const halfHeight = camera.height / (2 * camera.zoom);
    return {
      left: x - halfWidth,
      right: x + halfWidth,
      top: y - halfHeight,
      bottom: y + halfHeight,
    };
  }

  private minimumZoom() {
    const camera = this.cameras.main;
    return Math.max(camera.width / world.width, camera.height / world.height);
  }

  private boundedCenter(point: Point, zoom: number): Point {
    const camera = this.cameras.main;
    const halfWidth = camera.width / (2 * zoom);
    const halfHeight = camera.height / (2 * zoom);
    return {
      x: Phaser.Math.Clamp(point.x, halfWidth, world.width - halfWidth),
      y: Phaser.Math.Clamp(point.y, halfHeight, world.height - halfHeight),
    };
  }

  private updateCamera(delta: number, immediate = false) {
    const camera = this.cameras.main;
    const minimum = this.minimumZoom();
    const target = this.cameraTarget;
    const density = this.scale.displayScale.x;
    if (density !== this.cameraDensity) {
      const change = density / this.cameraDensity;
      target.zoom *= change;
      camera.setZoom(camera.zoom * change);
      this.cameraDensity = density;
    }
    target.zoom = Phaser.Math.Clamp(target.zoom, minimum, minimum * 4);

    const settlingMs = this.followsCar ? 110 : 40;
    const blend = immediate ? 1 : -Math.expm1(-delta / settlingMs);
    // Interpolate world units per pixel so a fixed screen point stays anchored.
    const inverseZoom = Phaser.Math.Linear(
      1 / camera.zoom,
      1 / target.zoom,
      blend,
    );
    const zoom = Math.max(minimum, 1 / inverseZoom);
    const current = camera.midPoint;
    const focus = this.zoomFocus;
    let center: Point;
    if (focus) {
      const currentScreen = this.toScreen(focus.world);
      const x = Phaser.Math.Linear(
        currentScreen.x,
        focus.viewport.x * camera.width,
        blend,
      );
      const y = Phaser.Math.Linear(
        currentScreen.y,
        focus.viewport.y * camera.height,
        blend,
      );
      center = this.boundedCenter(
        {
          x: focus.world.x - (x - camera.width / 2) / zoom,
          y: focus.world.y - (y - camera.height / 2) / zoom,
        },
        zoom,
      );
      target.center = center;
    } else {
      if (this.followsCar) {
        target.center = this.boundedCenter(this.position, target.zoom);
        // Following a smoothed point also eases into large jumps, such as a skipped trip.
        this.followCenter = {
          x: Phaser.Math.Linear(this.followCenter.x, target.center.x, blend),
          y: Phaser.Math.Linear(this.followCenter.y, target.center.y, blend),
        };
      }
      const goal = this.followsCar ? this.followCenter : target.center;
      center = this.boundedCenter(
        {
          x: Phaser.Math.Linear(current.x, goal.x, blend),
          y: Phaser.Math.Linear(current.y, goal.y, blend),
        },
        zoom,
      );
    }
    if (!this.followsCar) this.followCenter = center;
    camera.setZoom(zoom).centerOn(center.x, center.y);
    const markerScale = density / Math.max(zoom, 0.6 * density);
    for (const { marker } of this.stopMarkers) marker.setScale(markerScale);
  }

  private startManualCamera(rebase = false) {
    if (!this.followsCar && !rebase) return;
    const camera = this.cameras.main;
    this.cameraTarget.center = { x: camera.midPoint.x, y: camera.midPoint.y };
    this.cameraTarget.zoom = camera.zoom;
    this.followsCar = false;
    this.zoomFocus = null;
  }

  private toScreen(point: Point): Point {
    const camera = this.cameras.main;
    return {
      x: camera.width / 2 + (point.x - camera.midPoint.x) * camera.zoom,
      y: camera.height / 2 + (point.y - camera.midPoint.y) * camera.zoom,
    };
  }

  private fromScreen(point: Point): Point {
    const camera = this.cameras.main;
    return {
      x: camera.midPoint.x + (point.x - camera.width / 2) / camera.zoom,
      y: camera.midPoint.y + (point.y - camera.height / 2) / camera.zoom,
    };
  }

  private zoomAround(factor: number, anchor: Point, nextAnchor?: Point) {
    const camera = this.cameras.main;
    this.startManualCamera();
    const target = this.cameraTarget;
    const minimum = this.minimumZoom();
    const screen = nextAnchor ?? anchor;
    this.zoomFocus = {
      world: (nextAnchor && this.zoomFocus?.world) || this.fromScreen(anchor),
      viewport: { x: screen.x / camera.width, y: screen.y / camera.height },
    };
    // A wheel reversal cancels the pending zoom, starting at what is visible now.
    const reversing =
      !nextAnchor && (target.zoom - camera.zoom) * (factor - 1) < 0;
    const startZoom = reversing ? camera.zoom : target.zoom;
    target.zoom = Phaser.Math.Clamp(startZoom * factor, minimum, minimum * 4);
  }

  private attachControls() {
    const canvas = this.game.canvas;
    const listeners = new AbortController();
    const { signal } = listeners;
    const camera = this.cameras.main;
    const pointOf = (event: MouseEvent): Point => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((event.clientX - rect.left) * camera.width) / rect.width,
        y: ((event.clientY - rect.top) * camera.height) / rect.height,
      };
    };

    canvas.addEventListener(
      "pointerdown",
      (event) => {
        if (event.button !== 0 || this.pointers.size >= 2) return;
        const point = pointOf(event);
        canvas.setPointerCapture(event.pointerId);
        this.pointers.set(event.pointerId, {
          point,
          origin: point,
          dragged: this.pointers.size > 0,
        });
        if (this.pointers.size === 2) {
          this.startManualCamera(true);
          for (const pointer of this.pointers.values()) pointer.dragged = true;
        }
      },
      { signal },
    );

    canvas.addEventListener(
      "pointermove",
      (event) => {
        const pointer = this.pointers.get(event.pointerId);
        if (!pointer) return;
        const point = pointOf(event);
        const old = pointer.point;
        if (
          !pointer.dragged &&
          Math.hypot(point.x - pointer.origin.x, point.y - pointer.origin.y) <
            6 * this.cameraDensity
        )
          return;
        pointer.dragged = true;
        pointer.point = point;

        if (this.pointers.size === 2) {
          const other = [...this.pointers.entries()].find(
            ([id]) => id !== event.pointerId,
          )?.[1].point;
          if (!other) return;
          const lastDistance = Math.hypot(old.x - other.x, old.y - other.y);
          if (lastDistance > 0) {
            this.zoomAround(
              Math.hypot(point.x - other.x, point.y - other.y) / lastDistance,
              { x: (old.x + other.x) / 2, y: (old.y + other.y) / 2 },
              { x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 },
            );
          }
          return;
        }

        this.startManualCamera(this.zoomFocus !== null);
        const target = this.cameraTarget;
        target.center = this.boundedCenter(
          {
            x: target.center.x - (point.x - old.x) / target.zoom,
            y: target.center.y - (point.y - old.y) / target.zoom,
          },
          target.zoom,
        );
      },
      { signal },
    );

    canvas.addEventListener(
      "pointerup",
      (event) => {
        const pointer = this.pointers.get(event.pointerId);
        this.pointers.delete(event.pointerId);
        if (!pointer || pointer.dragged) return;
        const point = pointOf(event);
        let closest: CityStop | undefined;
        let distance = stopHitRadius * this.cameraDensity;
        for (const stop of stops) {
          const screen = this.toScreen(stop.position);
          const candidate = Math.hypot(screen.x - point.x, screen.y - point.y);
          if (candidate < distance) {
            closest = stop;
            distance = candidate;
          }
        }
        if (closest) this.options.onSelect(closest);
      },
      { signal },
    );

    const release = (event: PointerEvent) =>
      this.pointers.delete(event.pointerId);
    canvas.addEventListener("pointercancel", release, { signal });
    canvas.addEventListener("lostpointercapture", release, { signal });
    canvas.addEventListener(
      "wheel",
      (event) => {
        const unit = event.deltaMode;
        if (event.deltaY === 0) return;
        event.preventDefault();
        const distance =
          event.deltaY *
          (unit === 1
            ? 100 / 3
            : unit === 2
              ? camera.height / this.cameraDensity
              : 1);
        const steps = Phaser.Math.Clamp(distance / 100, -4, 4);
        this.zoomAround(1.15 ** -steps, pointOf(event));
      },
      { passive: false, signal },
    );

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      listeners.abort();
      this.pointers.clear();
    });
  }
}
