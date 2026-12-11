import type {
  ExcalidrawFrameElement,
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

/**
 * Storyboard data of one frame, stored at `frame.customData.director`.
 * All fields are optional — a missing field means the default behaviour.
 */
export type DirectorShot = {
  /** schema version, for future migrations */
  v: 1;
  /** speaker notes (plain text) */
  notes?: string;
  /** manual sort weight (ascending). Missing → automatic order */
  order?: number;
  camera?: {
    /** padding around the target frame (scene units) */
    padding?: number;
    fit?: "contain" | "scale-down";
  };
  spotlight?: {
    /** dimming strength 0–100 */
    dim?: number;
  };
  /** seconds to stay on this shot when auto-playing (unset → manual) */
  duration?: number;
};

export type DirectorFrame = ExcalidrawFrameElement & {
  isDeleted: false;
  customData: { director?: DirectorShot };
};

/** Deck-level settings. Not persisted into `.excalidraw` (the appState
 * storage whitelist would drop them) — defaults + local cache instead. */
export type DirectorSettings = {
  /** camera transition duration in ms */
  transition: number;
  /** default dimming strength 0–100 */
  dim: number;
  spotlight: boolean;
  notes: boolean;
};

export const DIRECTOR_DEFAULT_SETTINGS: DirectorSettings = {
  transition: 700,
  dim: 62,
  spotlight: true,
  notes: true,
};

export const DIRECTOR_SETTINGS_KEY = "excalidraw-director-settings";

const clampDim = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(100, Math.max(0, value))
    : DIRECTOR_DEFAULT_SETTINGS.dim;

export const loadDirectorSettings = (
  storage: Pick<Storage, "getItem"> | null,
): DirectorSettings => {
  try {
    const raw = storage?.getItem(DIRECTOR_SETTINGS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object") {
      return {
        transition:
          typeof parsed.transition === "number" &&
          Number.isFinite(parsed.transition) &&
          parsed.transition >= 0
            ? parsed.transition
            : DIRECTOR_DEFAULT_SETTINGS.transition,
        dim: clampDim(parsed.dim),
        spotlight: parsed.spotlight !== false,
        notes: parsed.notes !== false,
      };
    }
  } catch {
    // corrupted settings fall back to defaults
  }
  return { ...DIRECTOR_DEFAULT_SETTINGS };
};

export const saveDirectorSettings = (
  storage: Pick<Storage, "setItem"> | null,
  settings: DirectorSettings,
) => {
  try {
    storage?.setItem(DIRECTOR_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // storage may be unavailable (private mode, quota)
  }
};

/** Reads the director data of a frame. Never null. */
export const getDirectorShot = (
  frame: Readonly<Pick<ExcalidrawFrameElement, "customData">>,
): DirectorShot => {
  const shot = frame.customData?.director;
  return shot && typeof shot === "object" ? shot : { v: 1 };
};

const getOrder = (frame: DirectorFrame) => frame.customData?.director?.order;

const hasManualOrder = (frame: DirectorFrame) =>
  typeof getOrder(frame) === "number";

/**
 * Frames which become shots: top-level (not nested in another frame),
 * non-deleted `frame` elements. Nested frames are rendered, not listed.
 */
export const getDirectorFrames = (
  elements: readonly ExcalidrawElement[],
): DirectorFrame[] =>
  elements.filter(
    (el): el is DirectorFrame =>
      el.type === "frame" && !el.isDeleted && !el.frameId,
  );

/** First run of digits in a frame name, e.g. `"10. Summary"` → `10`. */
export const getLeadingNumber = (name: string | null): number | null => {
  const match = /\d+/.exec(name ?? "");
  return match ? Number(match[0]) : null;
};

/**
 * Timeline order (PRD §7.3):
 *
 * 1. when every shot has a manual `order` → ascending by `order`;
 * 2. otherwise by the leading number of the frame name (natural order), names
 *    without a number last;
 * 3. otherwise by name, default names (`Frame` / null) last;
 * 4. ties fall back to scene order (the element array order).
 */
export const sortDirectorFrames = (
  frames: readonly DirectorFrame[],
): DirectorFrame[] => {
  const sceneIndex = new Map(frames.map((frame, i) => [frame.id, i]));
  const manual = frames.length > 0 && frames.every(hasManualOrder);

  return [...frames].sort((a, b) => {
    if (manual) {
      const diff = getOrder(a)! - getOrder(b)!;
      if (diff !== 0) {
        return diff;
      }
    } else {
      const aNum = getLeadingNumber(a.name);
      const bNum = getLeadingNumber(b.name);
      if (aNum !== bNum) {
        if (aNum === null || bNum === null) {
          return aNum === null ? 1 : -1;
        }
        return aNum - bNum;
      }
      if (!isDefaultFrameName(a.name) && !isDefaultFrameName(b.name)) {
        const diff = a.name!.localeCompare(b.name!, undefined, {
          numeric: true,
        });
        if (diff !== 0) {
          return diff;
        }
      }
    }
    return sceneIndex.get(a.id)! - sceneIndex.get(b.id)!;
  });
};

const isDefaultFrameName = (name: string | null) =>
  !name || name.trim().toLowerCase() === "frame";

/** Whether the timeline is currently in manual (drag-sorted) order. */
export const isManualOrder = (frames: readonly DirectorFrame[]) =>
  frames.length > 0 && frames.every(hasManualOrder);
