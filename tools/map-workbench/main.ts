import type { MapLayer as Layer, MapPatch, MapRect as Rect } from "./store.ts";

type Point = { x: number; y: number };
type Patch = Omit<MapPatch, "file">;
type MapState = {
  width: number;
  height: number;
  mapUrl: string;
  maskUrl: string;
  patches: Patch[];
};
type Draft = {
  image: HTMLImageElement;
  title: string;
  rect: Rect;
  layer: Layer;
};
type Drag = { id: number; start: Point; pan: Point | null };

const api = "/api/map-workbench";
const label = { map: "Карта", mask: "Маска" };
const sizes = ["x", "y", "width", "height"] as const;

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Элемент ${id} недоступен`);
  return found as T;
}

const canvas = element<HTMLCanvasElement>("map-canvas");
const viewport = element("viewport");
const screen = contextFor(canvas);
const loading = element("canvas-loading");
const fields = sizes.map((key) => element<HTMLInputElement>(`rect-${key}`));
const fieldsError = element("coordinates-error");
const sourceFile = element<HTMLInputElement>("import-png");
const download = element<HTMLButtonElement>("download-crop");
const savePatch = element<HTMLButtonElement>("save-patch");
const clear = element<HTMLButtonElement>("clear-selection");
const title = element<HTMLInputElement>("request-title");
const details = element<HTMLTextAreaElement>("request-details");
const showPrompt = element<HTMLTextAreaElement>("prompt-preview");
const copy = element<HTMLButtonElement>("copy-request");
const saveRequest = element<HTMLButtonElement>("save-request");
const requestPath = element("request-path");
const draftPanel = element("draft-panel");
const draftPreview = element<HTMLImageElement>("draft-preview");
const maskFormat = element<HTMLSelectElement>("mask-format");
const patchList = element("patch-list");
const status = element("status");
const layerMap = element<HTMLButtonElement>("layer-map");
const layerMask = element<HTMLButtonElement>("layer-mask");
const toolSelect = element<HTMLButtonElement>("tool-select");
const toolPan = element<HTMLButtonElement>("tool-pan");
const zoomIn = element<HTMLButtonElement>("zoom-in");
const zoomOut = element<HTMLButtonElement>("zoom-out");
const fit = element<HTMLButtonElement>("fit-map");

let state: MapState | null = null;
let surfaces: Record<Layer, HTMLCanvasElement> | null = null;
let selection: Rect | null = null;
let layer: Layer = "map";
let tool: "select" | "pan" = "select";
let draft: Draft | null = null;
let preview: HTMLCanvasElement | null = null;
let drag: Drag | null = null;
let savedRequest = "";
let busy = false;
let importSequence = 0;
let drawFrame = 0;
let viewWidth = 0;
let viewHeight = 0;
let density = 1;
let offset: Point = { x: 0, y: 0 };
let scale = 1;

function contextFor(target: HTMLCanvasElement) {
  const context = target.getContext("2d");
  if (!context) throw new Error("Холст недоступен");
  return context;
}

function surface(width: number, height: number) {
  const result = document.createElement("canvas");
  result.width = width;
  result.height = height;
  return result;
}

function report(message: string, error = false) {
  status.textContent = message;
  status.dataset.error = String(error);
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "Операция не удалась";
}

async function fetchJson<T>(url: string, data?: unknown): Promise<T> {
  const response = await fetch(
    url,
    data === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  );
  const body: T & { error?: string } = await response.json().catch(() => {
    throw new Error("Локальная служба карты недоступна");
  });
  if (!response.ok)
    throw new Error(body.error ?? "Локальная служба карты недоступна");
  return body;
}

async function loadImage(url: string) {
  const result = new Image();
  result.src = url;
  await result.decode();
  return result;
}

function alphaToGrayscale(target: HTMLCanvasElement) {
  const context = contextFor(target);
  context.globalCompositeOperation = "source-in";
  context.fillStyle = "#fff";
  context.fillRect(0, 0, target.width, target.height);
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = "#000";
  context.fillRect(0, 0, target.width, target.height);
  context.globalCompositeOperation = "source-over";
}

async function loadState() {
  const next = await fetchJson<MapState>(`${api}/state`);
  let nextSurfaces = surfaces;
  let pending = next.patches;
  if (
    state &&
    nextSurfaces &&
    next.width === state.width &&
    next.height === state.height &&
    next.mapUrl === state.mapUrl &&
    next.maskUrl === state.maskUrl &&
    state.patches.every((patch, index) => patch.id === next.patches[index]?.id)
  ) {
    pending = pending.slice(state.patches.length);
  } else {
    const [map, mask] = await Promise.all([
      loadImage(next.mapUrl),
      loadImage(next.maskUrl),
    ]);
    nextSurfaces = {
      map: surface(next.width, next.height),
      mask: surface(next.width, next.height),
    };
    contextFor(nextSurfaces.map).drawImage(map, 0, 0, next.width, next.height);
    contextFor(nextSurfaces.mask).drawImage(
      mask,
      0,
      0,
      next.width,
      next.height,
    );
    alphaToGrayscale(nextSurfaces.mask);
  }
  const images = await Promise.all(pending.map(({ url }) => loadImage(url)));
  for (const [index, patch] of pending.entries()) {
    const { x, y, width, height } = patch.rect;
    contextFor(nextSurfaces[patch.layer]).drawImage(
      images[index],
      x,
      y,
      width,
      height,
    );
  }
  const initialLoad = !state;
  surfaces = nextSurfaces;
  state = next;
  element("map-size").textContent = `${next.width} × ${next.height} px`;
  for (const [index, maximum] of [
    next.width - 1,
    next.height - 1,
    next.width,
    next.height,
  ].entries()) {
    fields[index].max = String(maximum);
  }
  loading.hidden = true;
  if (initialLoad) resize();
  renderPatchList();
  updateControls();
  redraw();
}

function resize() {
  const oldCenter = worldAt({ x: viewWidth / 2, y: viewHeight / 2 });
  viewWidth = viewport.clientWidth;
  viewHeight = viewport.clientHeight;
  density = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(viewWidth * density);
  canvas.height = Math.round(viewHeight * density);
  if (state) {
    if (canvas.dataset.ready) {
      scale = Math.max(fitScale(), scale);
      centerOn(oldCenter);
    } else {
      canvas.dataset.ready = "true";
      scale = Math.min(viewWidth / state.width, fitScale() * 1.65);
      centerOn({ x: state.width * 0.51, y: state.height * 0.48 });
    }
  }
  redraw();
}

function fitScale() {
  if (!state) return 1;
  return Math.min(viewWidth / state.width, viewHeight / state.height) * 0.96;
}

function centerOn(point: Point) {
  offset = {
    x: viewWidth / 2 - point.x * scale,
    y: viewHeight / 2 - point.y * scale,
  };
  limitPan();
}

function limitPan() {
  if (!state) return;
  offset.x = Math.min(
    viewWidth - 40,
    Math.max(40 - state.width * scale, offset.x),
  );
  offset.y = Math.min(
    viewHeight - 40,
    Math.max(40 - state.height * scale, offset.y),
  );
}

function worldAt(point: Point): Point {
  return { x: (point.x - offset.x) / scale, y: (point.y - offset.y) / scale };
}

function changeScale(
  factor: number,
  point = { x: viewWidth / 2, y: viewHeight / 2 },
) {
  if (!state) return;
  const world = worldAt(point);
  scale = Math.max(fitScale(), Math.min(3, scale * factor));
  offset = { x: point.x - world.x * scale, y: point.y - world.y * scale };
  limitPan();
  redraw();
}

function drawOutline(rect: Rect, active: boolean) {
  const x = offset.x + rect.x * scale;
  const y = offset.y + rect.y * scale;
  const width = rect.width * scale;
  const height = rect.height * scale;
  if (active) {
    screen.fillStyle = "#efd66626";
    screen.fillRect(x, y, width, height);
  }
  screen.lineWidth = active ? 2 : 1.5;
  screen.strokeStyle = active ? "#efd666" : "#55c5b3";
  screen.setLineDash(active ? [6, 3] : []);
  screen.strokeRect(x, y, width, height);
  screen.setLineDash([]);
}

function redraw() {
  if (drawFrame) return;
  drawFrame = requestAnimationFrame(() => {
    drawFrame = 0;
    if (!surfaces || !state) return;
    screen.setTransform(density, 0, 0, density, 0, 0);
    screen.clearRect(0, 0, viewWidth, viewHeight);
    screen.drawImage(
      surfaces[layer],
      offset.x,
      offset.y,
      state.width * scale,
      state.height * scale,
    );
    if (preview && draft && draft.layer === layer) {
      const { x, y, width, height } = draft.rect;
      screen.drawImage(
        preview,
        offset.x + x * scale,
        offset.y + y * scale,
        width * scale,
        height * scale,
      );
    }
    for (const patch of state.patches) {
      if (patch.layer === layer) drawOutline(patch.rect, false);
    }
    if (selection) drawOutline(selection, true);
    element("zoom-level").textContent = `${Math.round(scale * 100)} %`;
  });
}

function setTool(next: typeof tool) {
  tool = next;
  toolSelect.setAttribute("aria-pressed", String(tool === "select"));
  toolPan.setAttribute("aria-pressed", String(tool === "pan"));
  viewport.dataset.tool = tool;
}

function setLayer(next: Layer) {
  if (next === layer) return;
  layer = next;
  layerMap.setAttribute("aria-pressed", String(layer === "map"));
  layerMask.setAttribute("aria-pressed", String(layer === "mask"));
  element("mask-help").hidden = layer !== "mask";
  resetDraft();
  setSavedRequest("");
  updateControls();
  redraw();
}

function setSavedRequest(path: string) {
  savedRequest = path;
  requestPath.textContent = path;
  requestPath.hidden = !path;
}

function resetDraft() {
  importSequence += 1;
  draft = null;
  preview = null;
  maskFormat.value = "grayscale";
  draftPanel.hidden = true;
  draftPreview.removeAttribute("src");
  sourceFile.value = "";
}

function validRect(rect: Rect | null): rect is Rect {
  return Boolean(
    state &&
      rect &&
      sizes.every((key) => Number.isInteger(rect[key])) &&
      rect.x >= 0 &&
      rect.y >= 0 &&
      rect.width > 0 &&
      rect.height > 0 &&
      rect.x + rect.width <= state.width &&
      rect.y + rect.height <= state.height,
  );
}

function setSelection(rect: Rect | null, sync = true, error = "") {
  if (JSON.stringify(rect) !== JSON.stringify(selection)) {
    resetDraft();
    setSavedRequest("");
  }
  selection = rect;
  if (sync) {
    for (const [index, key] of sizes.entries())
      fields[index].value = rect ? String(rect[key]) : "";
  }
  fieldsError.textContent = error;
  fieldsError.hidden = !error;
  updateControls();
  redraw();
}

function selectionFromFields() {
  const [x, y, width, height] = fields.map((field) => field.valueAsNumber);
  const rect = { x, y, width, height };
  setSelection(
    validRect(rect) ? rect : null,
    false,
    sizes.every((key) => Number.isFinite(rect[key])) && !validRect(rect)
      ? "Координаты и размеры должны быть целыми и находиться внутри карты."
      : "",
  );
}

function pointerAt(event: PointerEvent | WheelEvent) {
  const bounds = canvas.getBoundingClientRect();
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
}

function selectBetween(start: Point, end: Point) {
  if (!state) return;
  const left = Math.max(
    0,
    Math.min(state.width - 1, Math.floor(Math.min(start.x, end.x))),
  );
  const top = Math.max(
    0,
    Math.min(state.height - 1, Math.floor(Math.min(start.y, end.y))),
  );
  const right = Math.max(
    left + 1,
    Math.min(state.width, Math.ceil(Math.max(start.x, end.x))),
  );
  const bottom = Math.max(
    top + 1,
    Math.min(state.height, Math.ceil(Math.max(start.y, end.y))),
  );
  setSelection({ x: left, y: top, width: right - left, height: bottom - top });
}

function renderPatchList() {
  if (!state) return;
  element("patch-count").textContent = String(state.patches.length);
  element("patch-empty").hidden = state.patches.length > 0;
  patchList.hidden = state.patches.length === 0;
  patchList.replaceChildren(
    ...[...state.patches].reverse().map((patch) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      const name = document.createElement("strong");
      const meta = document.createElement("span");
      button.type = "button";
      const { x, y, width, height } = patch.rect;
      name.textContent = patch.title;
      meta.textContent = `${label[patch.layer]} · ${width} × ${height}`;
      button.title = `${patch.title} · X ${x} · Y ${y}`;
      button.append(name, meta);
      button.addEventListener("click", () => {
        setLayer(patch.layer);
        setSelection(patch.rect);
        scale = Math.max(
          fitScale(),
          Math.min(2, (viewWidth * 0.78) / width, (viewHeight * 0.78) / height),
        );
        centerOn({ x: x + width / 2, y: y + height / 2 });
        redraw();
      });
      item.append(button);
      return item;
    }),
  );
}

function intersects(a: Rect, b: Rect) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

function formatRect(rect: Rect) {
  return `X ${rect.x}, Y ${rect.y}, ${rect.width} × ${rect.height} px`;
}

function requestTitle(rect: Rect) {
  return title.value.trim() || `Фрагмент ${rect.x}–${rect.y}`;
}

function buildPrompt() {
  if (!state || !validRect(selection) || !details.value.trim()) return "";
  const rect = selection;
  const locks = state.patches.filter((patch) => intersects(patch.rect, rect));
  const layerInstruction =
    layer === "map"
      ? "Сохрани расположение зданий, бордюры, ось и ширину дорог, въезды и перспективу. Используй map-warehouse.png как референс качества и освещения."
      : "Подготовь только маску перекрытия. Чёрный открывает дорогу, белый перекрывает машину, серый даёт мягкий край. Форма маски следует контурам объектов карты.";
  const anchor = `Мастер ${state.width} × ${state.height} px, начало координат в верхнем левом углу. Фрагмент ${formatRect(rect)}.`;
  const ending = locks.map(
    (patch) =>
      `- ${label[patch.layer]} · ${patch.title} · ${formatRect(patch.rect)}`,
  );
  return [
    `«${requestTitle(rect)}». Слой «${label[layer]}».`,
    anchor,
    details.value.trim(),
    layerInstruction,
    `Верни PNG ровно ${rect.width} × ${rect.height} px. За пределами фрагмента сохрани исходные пиксели.`,
    ...(ending.length
      ? ["Сохрани ручные правки в пересекающихся областях.", ...ending]
      : []),
  ].join("\n");
}

function updateControls() {
  const hasSelection = validRect(selection);
  const prompt = buildPrompt();
  showPrompt.value = prompt;
  download.disabled = !hasSelection;
  sourceFile.disabled = !hasSelection || busy;
  savePatch.disabled = !draft || !preview || busy;
  clear.disabled = !hasSelection && fields.every((field) => field.value === "");
  copy.disabled = !prompt;
  saveRequest.disabled = !prompt || busy;
  fit.disabled = zoomIn.disabled = zoomOut.disabled = !state;
  const help =
    layer === "mask"
      ? "Чёрный открывает дорогу, белый перекрывает машину."
      : "Перетяните курсор для выделения. Колесо меняет масштаб.";
  element("canvas-help").textContent = state?.patches.some(
    (patch) => patch.layer === layer,
  )
    ? `${help} Бирюзовый контур отмечает ручную правку.`
    : help;
}

function crop(source: Layer, rect: Rect) {
  if (!surfaces) throw new Error("Карта ещё загружается");
  const block = surface(rect.width, rect.height);
  contextFor(block).drawImage(
    surfaces[source],
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    0,
    0,
    rect.width,
    rect.height,
  );
  return block;
}

function normalizeDraft() {
  if (!draft) return;
  const { rect, image, layer: draftLayer } = draft;
  const result =
    draftLayer === "map" ? crop("map", rect) : surface(rect.width, rect.height);
  const context = contextFor(result);
  if (draftLayer === "mask" && maskFormat.value === "grayscale") {
    context.fillStyle = "#000";
    context.fillRect(0, 0, rect.width, rect.height);
    context.filter = "grayscale(1)";
  }
  context.drawImage(image, 0, 0);
  if (draftLayer === "mask" && maskFormat.value === "alpha")
    alphaToGrayscale(result);
  context.filter = "none";
  preview = result;
  const thumbScale = Math.min(1, 180 / rect.width, 144 / rect.height);
  const thumb = surface(
    Math.max(1, Math.round(rect.width * thumbScale)),
    Math.max(1, Math.round(rect.height * thumbScale)),
  );
  contextFor(thumb).drawImage(preview, 0, 0, thumb.width, thumb.height);
  draftPreview.src = thumb.toDataURL();
  element("draft-file").textContent = draft.title;
  element("mask-format-row").hidden = draftLayer !== "mask";
  draftPanel.hidden = false;
  updateControls();
  redraw();
}

async function importPng() {
  const file = sourceFile.files?.[0];
  if (!file || !validRect(selection)) return;
  const rect = selection;
  const inputLayer = layer;
  resetDraft();
  updateControls();
  const sequence = importSequence;
  const url = URL.createObjectURL(file);
  try {
    if (
      !(file.type === "image/png" || (!file.type && /\.png$/i.test(file.name)))
    )
      throw new Error("Выберите PNG");
    const image = await loadImage(url);
    if (sequence !== importSequence) return;
    if (
      image.naturalWidth !== rect.width ||
      image.naturalHeight !== rect.height
    ) {
      throw new Error(
        `У фрагмента размер ${rect.width} × ${rect.height} px. В файле ${image.naturalWidth} × ${image.naturalHeight} px.`,
      );
    }
    draft = { image, title: file.name, rect, layer: inputLayer };
    normalizeDraft();
    report(
      "Предпросмотр готов. Сохраните правку, чтобы добавить её к мастеру.",
    );
  } catch (error) {
    if (sequence === importSequence) {
      updateControls();
      report(message(error), true);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

function downloadPng() {
  if (!validRect(selection)) return;
  const { x, y, width, height } = selection;
  crop(layer, selection).toBlob((blob) => {
    if (!blob) return report("Не удалось сформировать PNG", true);
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${layer}-${x}-${y}-${width}x${height}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "image/png");
}

async function perform(action: () => Promise<void>) {
  if (busy) return;
  busy = true;
  updateControls();
  try {
    await action();
  } catch (error) {
    report(message(error), true);
  } finally {
    busy = false;
    updateControls();
  }
}

savePatch.addEventListener("click", () => {
  if (!draft || !preview) return;
  const pending = draft;
  const png = preview.toDataURL();
  const filename = pending.title.replace(/\.png$/i, "").trim();
  const name = filename.slice(0, 120) || formatRect(pending.rect);
  void perform(async () => {
    await fetchJson(`${api}/patches`, {
      layer: pending.layer,
      rect: pending.rect,
      title: name,
      png,
    });
    if (draft === pending) resetDraft();
    await loadState();
    report("Ручная правка сохранена и попадёт поверх следующих генераций.");
  });
});

saveRequest.addEventListener("click", () => {
  const prompt = buildPrompt();
  if (!prompt || !validRect(selection)) return;
  const rect = selection;
  const selectedLayer = layer;
  void perform(async () => {
    const result = await fetchJson<{ path: string }>(`${api}/requests`, {
      layer: selectedLayer,
      rect,
      title: requestTitle(rect),
      prompt,
      mapPng: crop("map", rect).toDataURL(),
      maskPng: crop("mask", rect).toDataURL(),
    });
    if (buildPrompt() === prompt) setSavedRequest(result.path);
    report(`Запрос сохранён. ${result.path}`);
  });
});

copy.addEventListener("click", async () => {
  const prompt = buildPrompt();
  if (!prompt) return;
  try {
    await navigator.clipboard.writeText(
      savedRequest ? `Файлы запроса в ${savedRequest}\n\n${prompt}` : prompt,
    );
    report("Запрос скопирован.");
  } catch {
    showPrompt.closest("details")?.setAttribute("open", "");
    showPrompt.focus();
    showPrompt.select();
    report("Текст выделен. Нажмите Ctrl+C.");
  }
});

canvas.addEventListener("pointerdown", (event) => {
  if (!state || drag || (event.button !== 0 && event.button !== 1)) return;
  const cursor = pointerAt(event);
  const pan = tool === "pan" || event.shiftKey || event.button === 1;
  const point = worldAt(cursor);
  if (
    !pan &&
    (point.x < 0 ||
      point.y < 0 ||
      point.x >= state.width ||
      point.y >= state.height)
  )
    return;
  drag = {
    id: event.pointerId,
    start: pan ? cursor : point,
    pan: pan ? { ...offset } : null,
  };
  canvas.setPointerCapture(event.pointerId);
  if (pan) viewport.dataset.dragging = "true";
  else selectBetween(point, point);
});

canvas.addEventListener("pointermove", (event) => {
  if (drag?.id !== event.pointerId) return;
  const cursor = pointerAt(event);
  if (drag.pan) {
    offset = {
      x: drag.pan.x + cursor.x - drag.start.x,
      y: drag.pan.y + cursor.y - drag.start.y,
    };
    limitPan();
    redraw();
  } else {
    selectBetween(drag.start, worldAt(cursor));
  }
});

for (const event of [
  "pointerup",
  "pointercancel",
  "lostpointercapture",
] as const) {
  canvas.addEventListener(event, (pointer) => {
    if (drag?.id === pointer.pointerId) {
      drag = null;
      delete viewport.dataset.dragging;
    }
  });
}

canvas.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    changeScale(
      Math.exp(-Math.max(-180, Math.min(180, event.deltaY)) / 500),
      pointerAt(event),
    );
  },
  { passive: false },
);

for (const field of fields)
  field.addEventListener("input", selectionFromFields);
for (const field of [title, details])
  field.addEventListener("input", () => {
    setSavedRequest("");
    updateControls();
  });
clear.addEventListener("click", () => setSelection(null));
download.addEventListener("click", downloadPng);
sourceFile.addEventListener("change", () => void importPng());
maskFormat.addEventListener("change", normalizeDraft);
layerMap.addEventListener("click", () => setLayer("map"));
layerMask.addEventListener("click", () => setLayer("mask"));
toolSelect.addEventListener("click", () => setTool("select"));
toolPan.addEventListener("click", () => setTool("pan"));
zoomIn.addEventListener("click", () => changeScale(1.3));
zoomOut.addEventListener("click", () => changeScale(1 / 1.3));
fit.addEventListener("click", () => {
  if (!state) return;
  scale = fitScale();
  centerOn({ x: state.width / 2, y: state.height / 2 });
  redraw();
});

new ResizeObserver(resize).observe(viewport);
updateControls();
void loadState().catch((error: unknown) => {
  loading.textContent = message(error);
  report(message(error), true);
});
