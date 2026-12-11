import { MIME_TYPES } from "@excalidraw/common";

import { getCommonBounds } from "@excalidraw/element";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

import { fileSave } from "../data/filesystem";
import { t } from "../i18n";
import {
  exportScene,
  getExportConfigFromAppState,
  serializeSvg,
} from "../scene/export";

import { PLAYER_CSS, PLAYER_MARKUP, PLAYER_SCRIPT } from "./playerSource";

import type {
  DirectorFrame,
  DirectorSettings,
  DirectorShot,
} from "./directorData";
import type { AppState, BinaryFiles } from "../types";

/** margin (svg units) kept around the scene's elements in the exported page */
const EXPORT_MARGIN = 200;

export type DirectorExportShot = {
  id: string;
  name: string;
  /** frame bounds, in the coordinates of the exported SVG */
  x: number;
  y: number;
  width: number;
  height: number;
  notes: string;
  padding: number;
  fit: "contain" | "scale-down";
  dim: number;
  duration: number | null;
  empty: boolean;
};

type ExportArgs = {
  elements: readonly NonDeletedExcalidrawElement[];
  appState: AppState;
  files: BinaryFiles;
  frames: readonly DirectorFrame[];
  settings: DirectorSettings;
  /** filename without extension */
  name: string;
};

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/**
 * Builds a self-contained presentation page: the whole scene as one inline
 * SVG, one camera rectangle per shot, and a dependency-free player. Works
 * from `file://` with no network access.
 */
export const buildDirectorWebPage = async ({
  elements,
  appState,
  files,
  frames,
  settings,
  name,
}: ExportArgs) => {
  // An explicit crop makes the SVG's coordinate system deterministic —
  // `svg = scene - crop.origin` — regardless of how the exporter would
  // otherwise recenter the content.
  const [x1, y1, x2, y2] = getCommonBounds(elements);
  const crop = {
    x: x1 - EXPORT_MARGIN,
    y: y1 - EXPORT_MARGIN,
    width: x2 - x1 + EXPORT_MARGIN * 2,
    height: y2 - y1 + EXPORT_MARGIN * 2,
  };

  const svg = await exportScene({
    type: "svg",
    data: { elements, appState, files },
    config: {
      ...getExportConfigFromAppState(appState),
      x: crop.x,
      y: crop.y,
      width: crop.width,
      height: crop.height,
      padding: 0,
      fit: "none",
      scale: 1,
    },
  });

  const offset = { x: -crop.x, y: -crop.y };

  const shots: DirectorExportShot[] = frames.map((frame) => {
    const shot: DirectorShot = frame.customData?.director ?? { v: 1 };
    return {
      id: frame.id,
      name: frame.name || t("element.frame"),
      x: frame.x + offset.x,
      y: frame.y + offset.y,
      width: frame.width,
      height: frame.height,
      notes: shot.notes ?? "",
      padding: shot.camera?.padding ?? 0,
      fit: shot.camera?.fit ?? "contain",
      dim: shot.spotlight?.dim ?? settings.dim,
      duration: shot.duration ?? null,
      empty: !elements.some((el) => el.frameId === frame.id),
    };
  });

  const [, , width, height] = svg
    .getAttribute("viewBox")!
    .split(" ")
    .map(Number);

  const data = {
    width,
    height,
    transition: settings.transition,
    spotlight: settings.spotlight,
    notes: settings.notes,
    dim: settings.dim,
    shots,
    labels: {
      title: t("director.title"),
      prev: t("director.prev"),
      next: t("director.next"),
      play: t("director.play"),
      pause: t("director.pause"),
      spotlight: t("director.spotlight"),
      dimming: t("director.dimming"),
      notes: t("director.notes"),
      noNotes: t("director.noNotes"),
      fullscreen: t("director.fullscreen"),
    },
  };

  // `</script>` inside the JSON would end the data block early
  const json = JSON.stringify(data).replace(/</g, "\\u003c");

  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(name)}</title>`,
    `<style>\n${PLAYER_CSS}</style>`,
    "</head>",
    "<body>",
    PLAYER_MARKUP,
    '<div id="director-stage"><div id="director-world">',
    serializeSvg(svg),
    "</div>",
    '<div id="director-spot" aria-hidden="true"></div>',
    "</div>",
    `<script type="application/json" id="director-data">${json}</script>`,
    `<script>\n${PLAYER_SCRIPT}</script>`,
    "</body>",
    "</html>",
  ].join("\n");
};

export const exportDirectorWebPage = async (args: ExportArgs) => {
  const html = await buildDirectorWebPage(args);

  await fileSave(new Blob([html], { type: MIME_TYPES.html }), {
    name: args.name,
    extension: "html",
    description: t("director.exportWebPage"),
  });
};
