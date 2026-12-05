import { randomBytes } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

export const mapGeometry = { width: 2823, height: 5010 } as const;
export const apiPath = "/api/map-workbench";

export type MapLayer = "map" | "mask";

export interface MapRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Selection {
  layer: MapLayer;
  rect: MapRect;
  title: string;
}

interface RecordMetadata extends Selection {
  id: string;
  createdAt: string;
}

export interface MapPatch extends RecordMetadata {
  url: string;
  file: string;
}

export class InputError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const recordId = /^\d{13}-[a-f0-9]{12}$/;
const pngSignature = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const pngEnd = Buffer.from("0000000049454e44ae426082", "hex");
const appends = new Map<string, Promise<unknown>>();

function isMissing(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}

async function regularFile(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isFile();
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

function localDirectory(root: string, value: string): string {
  const directory = resolve(root, value);
  const relativePath = relative(root, directory);
  if (
    !relativePath ||
    relativePath === ".." ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath)
  ) {
    throw new Error("Папка материалов должна лежать внутри проекта.");
  }
  return directory;
}

export function getOverrideDirectory(root: string): string {
  return localDirectory(
    root,
    process.env.X5_MAP_OVERRIDE_DIR || "art/map-overrides",
  );
}

export function getRequestDirectory(root: string): string {
  return localDirectory(
    root,
    process.env.X5_MAP_REQUEST_DIR || ".city-map-work/requests",
  );
}

export async function getMapSources(
  root: string,
): Promise<{ map: string; mask: string }> {
  const masterDirectory = resolve(root, ".city-map-work/retouch");
  const assets = resolve(root, "src/city/assets");
  const [map, mask] = await Promise.all([
    matchingMaster(
      join(masterDirectory, "master-restored.png"),
      join(masterDirectory, "exports/map-hd.webp"),
      join(assets, "map-hd.webp"),
    ),
    matchingMaster(
      join(root, ".city-map-work/occlusion-v2/exports/mask-master-alpha.png"),
      join(root, ".city-map-work/occlusion-v2/exports/map-hd-occlusion.png"),
      join(assets, "map-hd-occlusion.png"),
    ),
  ]);
  return { map, mask };
}

async function matchingMaster(
  master: string,
  previousExport: string,
  installed: string,
): Promise<string> {
  if (!(await regularFile(master)) || !(await regularFile(previousExport))) {
    return installed;
  }
  const [previous, current] = await Promise.all(
    [previousExport, installed].map((path) => readFile(path)),
  );
  return previous.equals(current) ? master : installed;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new InputError("Ожидается объект JSON.");
  }
  return value as Record<string, unknown>;
}

function asText(value: unknown, limit: number, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > limit) {
    throw new InputError(
      `${label} должен содержать от 1 до ${limit} символов.`,
    );
  }
  return value.trim();
}

function asPixel(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new InputError("Координаты и размеры задаются целыми пикселями.");
  }
  return value;
}

function selection(fields: Record<string, unknown>): Selection {
  const { layer, title } = fields;
  if (layer !== "map" && layer !== "mask") {
    throw new InputError("Выберите слой карты или маску перекрытия.");
  }
  const values = asRecord(fields.rect);
  const rect = {
    x: asPixel(values.x),
    y: asPixel(values.y),
    width: asPixel(values.width),
    height: asPixel(values.height),
  };
  if (
    rect.width === 0 ||
    rect.height === 0 ||
    rect.x + rect.width > mapGeometry.width ||
    rect.y + rect.height > mapGeometry.height
  ) {
    throw new InputError("Фрагмент должен помещаться в границах карты.");
  }
  return { layer, rect, title: asText(title, 120, "Заголовок") };
}

function png(value: unknown, rect: MapRect): Buffer {
  if (typeof value !== "string") {
    throw new InputError("Приложите изображение в формате PNG.");
  }
  const encoded = value.replace(/^data:image\/png;base64,/, "");
  const bytes = Buffer.from(encoded, "base64");
  if (
    bytes.length < 45 ||
    bytes.toString("base64") !== encoded ||
    !bytes.subarray(0, pngSignature.length).equals(pngSignature) ||
    !bytes.subarray(-pngEnd.length).equals(pngEnd)
  ) {
    throw new InputError("Приложите корректный файл PNG.");
  }
  if (
    bytes.readUInt32BE(16) !== rect.width ||
    bytes.readUInt32BE(20) !== rect.height
  ) {
    throw new InputError(
      `Размер PNG должен совпадать с выделением ${rect.width}×${rect.height}.`,
    );
  }
  return bytes;
}

async function recordIds(directory: string): Promise<string[]> {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && recordId.test(entry.name))
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

function patchFromRecord(folder: string, metadata: RecordMetadata): MapPatch {
  return {
    ...metadata,
    file: join(folder, "patch.png"),
    url: `${apiPath}/patches/${metadata.id}.png`,
  };
}

export async function listPatches(directory: string): Promise<MapPatch[]> {
  const ids = await recordIds(directory);
  return Promise.all(ids.map((id) => readPatch(directory, id)));
}

export async function getPatch(
  directory: string,
  id: string,
): Promise<MapPatch | undefined> {
  if (!recordId.test(id)) return undefined;
  try {
    if (!(await lstat(join(directory, id))).isDirectory()) return undefined;
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
  return readPatch(directory, id);
}

async function readPatch(directory: string, id: string): Promise<MapPatch> {
  const folder = join(directory, id);
  const manifest = join(folder, "patch.json");
  if (!(await regularFile(manifest))) {
    throw new Error(`У ручной правки ${id} отсутствует patch.json.`);
  }
  const metadata = asRecord(JSON.parse(await readFile(manifest, "utf8")));
  if (metadata.id !== id || typeof metadata.createdAt !== "string") {
    throw new Error(`Неверное описание ручной правки ${id}.`);
  }
  const patch = patchFromRecord(folder, {
    ...selection(metadata),
    id,
    createdAt: metadata.createdAt,
  });
  if (!(await regularFile(patch.file))) {
    throw new Error(`У ручной правки ${id} отсутствует patch.png.`);
  }
  return patch;
}

async function appendBundle(
  directory: string,
  record: Selection,
  writeFiles: (temp: string, metadata: RecordMetadata) => Promise<void>,
): Promise<{ folder: string; metadata: RecordMetadata }> {
  const earlier = appends.get(directory);
  const current = (earlier ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      await mkdir(directory, { recursive: true });
      const last = (await recordIds(directory)).at(-1);
      const previousTime = last ? Number(last.slice(0, 13)) : 0;
      const now = Math.max(Date.now(), previousTime + 1);
      const id = `${now}-${randomBytes(6).toString("hex")}`;
      const metadata = {
        ...record,
        id,
        createdAt: new Date(now).toISOString(),
      };
      const temp = await mkdtemp(join(directory, ".pending-"));
      const folder = join(directory, id);
      try {
        await writeFiles(temp, metadata);
        await rename(temp, folder);
      } catch (error) {
        await rm(temp, { recursive: true, force: true }).catch(() => undefined);
        throw error;
      }
      return { folder, metadata };
    });
  appends.set(directory, current);
  try {
    return await current;
  } finally {
    if (appends.get(directory) === current) appends.delete(directory);
  }
}

export async function savePatch(
  root: string,
  body: unknown,
): Promise<MapPatch> {
  const fields = asRecord(body);
  const record = selection(fields);
  const pixels = png(fields.png, record.rect);
  const { folder, metadata } = await appendBundle(
    getOverrideDirectory(root),
    record,
    async (temp, manifest) => {
      await writeFile(join(temp, "patch.png"), pixels);
      await writeFile(
        join(temp, "patch.json"),
        `${JSON.stringify(manifest, null, 2)}\n`,
      );
    },
  );
  return patchFromRecord(folder, metadata);
}

export async function saveRequest(root: string, body: unknown) {
  const fields = asRecord(body);
  const record = selection(fields);
  const prompt = asText(fields.prompt, 16_000, "Запрос");
  const reference = png(fields.mapPng, record.rect);
  const mask = png(fields.maskPng, record.rect);
  const { folder } = await appendBundle(
    getRequestDirectory(root),
    record,
    async (temp, manifest) => {
      await writeFile(join(temp, "map.png"), reference);
      await writeFile(join(temp, "mask.png"), mask);
      await writeFile(join(temp, "prompt.md"), `${prompt}\n`);
      await writeFile(
        join(temp, "request.json"),
        `${JSON.stringify(manifest, null, 2)}\n`,
      );
    },
  );
  const path = relative(root, folder).split(sep).join("/");
  return {
    path,
    imagePath: `${path}/map.png`,
    maskPath: `${path}/mask.png`,
    promptPath: `${path}/prompt.md`,
  };
}
