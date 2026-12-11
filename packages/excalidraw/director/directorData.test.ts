import { describe, expect, it } from "vitest";

import type { ExcalidrawFrameElement } from "@excalidraw/element/types";

import {
  getDirectorFrames,
  getDirectorShot,
  isManualOrder,
  loadDirectorSettings,
  sortDirectorFrames,
  type DirectorFrame,
} from "./directorData";

const frame = (
  id: string,
  name: string | null,
  order?: number,
): DirectorFrame =>
  ({
    id,
    type: "frame",
    name,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    isDeleted: false,
    frameId: null,
    customData: order === undefined ? {} : { director: { v: 1, order } },
  } as unknown as ExcalidrawFrameElement as DirectorFrame);

const names = (frames: DirectorFrame[]) => frames.map((f) => f.name);

const memoryStorage = (initial?: string) => {
  const data = new Map<string, string>(
    initial ? [["excalidraw-director-settings", initial]] : [],
  );
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};

describe("director: ordering", () => {
  it("sorts by the leading number of the name in natural order", () => {
    expect(
      names(
        sortDirectorFrames([
          frame("c", "10. Summary"),
          frame("a", "1. Intro"),
          frame("b", "2. Problem"),
        ]),
      ),
    ).toEqual(["1. Intro", "2. Problem", "10. Summary"]);
  });

  it("puts names without a number last", () => {
    expect(
      names(
        sortDirectorFrames([
          frame("a", "Outro"),
          frame("b", "2. B"),
          frame("c", "Intro"),
        ]),
      ),
    ).toEqual(["2. B", "Intro", "Outro"]);
  });

  it("falls back to scene order for default names", () => {
    expect(
      names(
        sortDirectorFrames([
          frame("a", null),
          frame("b", "Frame"),
          frame("c", "Frame"),
        ]),
      ),
    ).toEqual([null, "Frame", "Frame"]);
  });

  it("falls back to scene order for duplicate names", () => {
    expect(
      sortDirectorFrames([frame("a", "Steps"), frame("b", "Steps")]).map(
        (f) => f.id,
      ),
    ).toEqual(["a", "b"]);
  });

  it("uses the manual order once every shot has one", () => {
    expect(
      sortDirectorFrames([
        frame("a", "1. Intro", 3),
        frame("b", "2. Problem", 1),
        frame("c", "3. End", 2),
      ]).map((f) => f.id),
    ).toEqual(["b", "c", "a"]);
  });

  it("ignores a partial manual order", () => {
    const frames = [frame("a", "2. B", 1), frame("b", "1. A")];
    expect(names(sortDirectorFrames(frames))).toEqual(["1. A", "2. B"]);
    expect(isManualOrder(frames)).toBe(false);
    expect(isManualOrder([frame("a", "x", 1)])).toBe(true);
  });
});

describe("director: data", () => {
  it("lists only top-level, non-deleted frames", () => {
    const inner = { ...frame("inner", "inner"), frameId: "outer" };
    const deleted = { ...frame("deleted", "deleted"), isDeleted: true };
    const rect = { type: "rectangle", isDeleted: false, frameId: null };
    expect(
      getDirectorFrames([
        frame("outer", "outer"),
        inner,
        deleted,
        rect,
      ] as any).map((f) => f.id),
    ).toEqual(["outer"]);
  });

  it("reads a missing shot as an empty v1 object", () => {
    const withData = frame("a", "a");
    withData.customData = { director: { v: 1, notes: "hi" } };
    expect(getDirectorShot(frame("b", "b"))).toEqual({ v: 1 });
    expect(getDirectorShot(withData)).toEqual({ v: 1, notes: "hi" });
  });

  it("loads cached settings and falls back to defaults when corrupt", () => {
    expect(
      loadDirectorSettings(memoryStorage('{"dim":30,"notes":false}')),
    ).toEqual({
      transition: 700,
      dim: 30,
      spotlight: true,
      notes: false,
    });
    expect(loadDirectorSettings(memoryStorage("not json"))).toEqual(
      loadDirectorSettings(null),
    );
    expect(loadDirectorSettings(memoryStorage('{"dim":500}')).dim).toBe(100);
  });
});
