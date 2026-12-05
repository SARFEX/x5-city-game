import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { relative, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Plugin } from "vite";
import {
  apiPath,
  getMapSources,
  getOverrideDirectory,
  getPatch,
  InputError,
  listPatches,
  type MapPatch,
  mapGeometry,
  savePatch,
  saveRequest,
} from "./store.ts";

const maxBodyBytes = 32 * 1024 * 1024;
const editorPath = "/tools/map-workbench";
const localHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);
const localAddresses = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

function localOrigin(request: IncomingMessage): string | null {
  if (!localAddresses.has(request.socket.remoteAddress ?? "")) return null;
  try {
    const url = new URL(`http://${request.headers.host}`);
    return localHosts.has(url.hostname) &&
      url.pathname === "/" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(body));
}

async function jsonBody(request: IncomingMessage): Promise<unknown> {
  const mime = request.headers["content-type"]?.split(";")[0].trim();
  if (mime !== "application/json") {
    throw new InputError("Отправьте запрос в формате JSON.", 415);
  }
  const sizeError = new InputError(
    "Этот фрагмент слишком большой. Выделите меньшую область карты.",
    413,
  );
  if (Number(request.headers["content-length"]) > maxBodyBytes) throw sizeError;
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > maxBodyBytes) throw sizeError;
    chunks.push(buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new InputError("Не удалось прочитать JSON запроса.");
  }
}

async function image(response: ServerResponse, path: string) {
  const { size } = await stat(path);
  response.writeHead(200, {
    "Content-Type": path.endsWith(".webp") ? "image/webp" : "image/png",
    "Content-Length": size,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  await pipeline(createReadStream(path), response);
}

function publicPatch(root: string, { file, ...metadata }: MapPatch) {
  return { ...metadata, path: relative(root, file).split(sep).join("/") };
}

async function serveApi(
  root: string,
  path: string,
  origin: string,
  request: IncomingMessage,
  response: ServerResponse,
) {
  if (request.method === "GET") {
    if (path === "/state") {
      const patches = await listPatches(getOverrideDirectory(root));
      json(response, 200, {
        ...mapGeometry,
        mapUrl: `${apiPath}/source-map`,
        maskUrl: `${apiPath}/source-mask`,
        patches: patches.map((patch) => publicPatch(root, patch)),
      });
      return;
    }
    if (path === "/source-map" || path === "/source-mask") {
      const sources = await getMapSources(root);
      await image(
        response,
        path === "/source-map" ? sources.map : sources.mask,
      );
      return;
    }
    const id = /^\/patches\/(\d{13}-[a-f0-9]{12})\.png$/.exec(path)?.[1];
    if (id) {
      const patch = await getPatch(getOverrideDirectory(root), id);
      if (patch) {
        await image(response, patch.file);
        return;
      }
    }
  }
  if (
    request.method === "POST" &&
    (path === "/patches" || path === "/requests")
  ) {
    if (request.headers.origin !== origin) {
      throw new InputError(
        "Откройте редактор на этом же локальном адресе.",
        403,
      );
    }
    const body = await jsonBody(request);
    const saved =
      path === "/patches"
        ? publicPatch(root, await savePatch(root, body))
        : await saveRequest(root, body);
    json(response, 201, saved);
    return;
  }
  throw new InputError("Такой маршрут редактора отсутствует.", 404);
}

export function mapWorkbench(): Plugin {
  return {
    name: "map-workbench",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        let path: string;
        try {
          path = decodeURIComponent(
            new URL(request.url ?? "/", "http://localhost").pathname,
          );
        } catch {
          next();
          return;
        }
        const api = path === apiPath || path.startsWith(`${apiPath}/`);
        const editor = path === editorPath || path.startsWith(`${editorPath}/`);
        if (!api && !editor) {
          next();
          return;
        }
        const origin = localOrigin(request);
        if (!origin) {
          json(response, 403, {
            error: "Редактор доступен с этого компьютера.",
          });
          return;
        }
        if (!api) {
          next();
          return;
        }
        void serveApi(
          server.config.root,
          path.slice(apiPath.length),
          origin,
          request,
          response,
        ).catch((error: unknown) => {
          if (response.destroyed || response.headersSent) return;
          if (!(error instanceof InputError))
            server.config.logger.error(String(error));
          const status = error instanceof InputError ? error.status : 500;
          if (status === 413) response.setHeader("Connection", "close");
          json(response, status, {
            error:
              error instanceof InputError
                ? error.message
                : "Не удалось открыть или сохранить материалы карты.",
          });
        });
      });
    },
  };
}
