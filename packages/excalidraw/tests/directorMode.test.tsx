import React from "react";

import { KEYS, sceneCoordsToViewportCoords } from "@excalidraw/common";

import { getNonDeletedElements } from "@excalidraw/element";

import { t } from "../i18n";

import { Excalidraw } from "../index";

import { buildDirectorWebPage } from "../director/exportDirectorWebPage";

import { API } from "./helpers/api";
import { Keyboard } from "./helpers/ui";
import { act, mockBoundingClientRect, render, waitFor } from "./test-utils";
import { GlobalTestState } from "./test-utils";

const { h } = window;

const query = (selector: string) =>
  GlobalTestState.renderResult.container.querySelectorAll(selector);

const addFrame = (
  name: string | null,
  x: number,
  opts: { width?: number; child?: boolean } = {},
) => {
  const frame = API.createElement({
    type: "frame",
    x,
    y: 0,
    width: opts.width ?? 100,
    height: 80,
  });
  API.setElements([...getNonDeletedElements(h.app.getSceneElements()), frame]);
  API.updateElement(frame, { name });
  if (opts.child) {
    const child = API.createElement({
      type: "rectangle",
      x: x + 10,
      y: 10,
      width: 20,
      height: 20,
    });
    API.setElements([
      ...getNonDeletedElements(h.app.getSceneElements()),
      child,
    ]);
    API.updateElement(child, { frameId: frame.id });
  }
  return frame;
};

const shotIds = () =>
  Array.from(query('[data-testid="director-shot"]')).map((node) =>
    node.getAttribute("data-shot-id"),
  );

const toggle = () =>
  h.app.actionManager.executeAction(
    h.app.actionManager.actions.toggleDirectorMode,
    "api",
  );

// the action label is a translation key: the command palette resolves it
// with t(), which throws on a raw string
const toggleLabel = () => {
  const action = h.app.actionManager.actions.toggleDirectorMode;
  return t(
    (action.label as (...args: unknown[]) => string)(
      [],
      h.state,
      h.app,
    ) as Parameters<typeof t>[0],
  );
};

describe("director mode", () => {
  beforeEach(async () => {
    mockBoundingClientRect();
    await render(<Excalidraw handleKeyboardGlobally={true} />);
    await waitFor(() => expect(h.state.width).toBe(200));
  });

  afterEach(() => {
    if (h.app.director.getState().active) {
      toggle();
    }
  });

  it("does not enter without frames and offers the frame tool", async () => {
    toggle();

    expect(h.app.director.getState().active).toBe(false);
    expect(h.state.viewModeEnabled).toBe(false);
    await waitFor(() =>
      expect(document.querySelector(".Toast")?.textContent).toContain(
        "There are no frames yet. Group your content into frames to build the storyboard.",
      ),
    );
    expect(
      (document.querySelector(".Toast__action") as HTMLButtonElement)
        ?.textContent,
    ).toBe("Frame tool");
  });

  it("builds a timeline with one card per frame in play order", async () => {
    addFrame("10. Summary", 300, { child: true });
    addFrame("1. Intro", 0);
    addFrame("2. Problem", 100);

    expect(toggleLabel()).toBe("Director mode");

    toggle();

    await waitFor(() => expect(shotIds()).toHaveLength(3));
    const frames = h.app.director.getShots();
    expect(shotIds()).toEqual([
      frames.find((f) => f.name === "1. Intro")!.id,
      frames.find((f) => f.name === "2. Problem")!.id,
      frames.find((f) => f.name === "10. Summary")!.id,
    ]);
    expect(query('[data-testid="director-progress"]')[0].textContent).toBe(
      "1 / 3",
    );
    expect(h.state.viewModeEnabled).toBe(true);
    expect(query('[data-testid="director-timeline"]')).toHaveLength(1);

    expect(toggleLabel()).toBe("Exit director mode");
  });

  it("navigates with the keyboard, spotlights and exits with Escape", async () => {
    addFrame("1. Intro", 0, { child: true });
    addFrame("2. Problem", 400, { child: true });

    const scrollBefore = h.state.scrollX;
    toggle();
    await waitFor(() => expect(shotIds()).toHaveLength(2));

    // playback: Space is claimed by the director layer
    await act(async () => {
      Keyboard.keyPress(KEYS.SPACE);
    });
    expect(h.app.director.getState().playing).toBe(true);

    await act(async () => {
      Keyboard.keyPress(KEYS.ARROW_RIGHT);
    });
    await waitFor(() =>
      expect(query('[data-testid="director-progress"]')[0].textContent).toBe(
        "2 / 2",
      ),
    );
    expect(h.app.director.getCurrentFrame()?.name).toBe("2. Problem");

    await act(async () => {
      Keyboard.keyPress(KEYS.ARROW_RIGHT);
    });
    // no wrap-around at the end
    expect(h.app.director.getCurrentFrame()?.name).toBe("2. Problem");

    await waitFor(() =>
      expect(
        query('[data-testid="director-spotlight"]')[0].className,
      ).toContain("director-mask--on"),
    );

    // the spotlight hole sits on the current frame: scene → viewport is
    // (scene + scroll) * zoom + canvas offset, like the scene renderer
    await act(async () => {
      h.app.director.focusCurrent(false);
    });
    const frame = h.app.director.getCurrentFrame()!;
    const { zoom } = h.state;
    const expected = sceneCoordsToViewportCoords(
      { sceneX: frame.x, sceneY: frame.y },
      h.state,
    );
    const hole = query(
      '[data-testid="director-spotlight"] > div',
    )[0] as HTMLElement;
    const [holeX, holeY] = hole.style.transform.match(/-?[\d.]+/g)!.map(Number);
    expect(holeX + 12).toBeCloseTo(expected.x, 5);
    expect(holeY + 12).toBeCloseTo(expected.y, 5);
    expect(parseFloat(hole.style.width)).toBeCloseTo(
      frame.width * zoom.value + 24,
      5,
    );

    // changes to notes or order are announced on exit
    await act(async () => {
      h.app.syncActionResult(
        h.app.director.updateShot(frame.id, { notes: "Say this" }),
      );
    });
    await act(async () => {
      Keyboard.keyPress(KEYS.ESCAPE);
    });
    await waitFor(() =>
      expect(document.querySelector(".Toast")?.textContent).toContain(
        "Notes and order are saved with the scene",
      ),
    );

    expect(h.app.director.getState().active).toBe(false);
    expect(h.state.viewModeEnabled).toBe(false);
    expect(h.state.scrollX).toBe(scrollBefore);
  });

  it("stores notes on the frame and keeps them undoable", async () => {
    const frame = addFrame("1. Intro", 0);

    toggle();
    await waitFor(() =>
      expect(query('[data-testid="director-notes-input"]')).toHaveLength(1),
    );

    const textarea = query(
      '[data-testid="director-notes-input"]',
    )[0] as HTMLTextAreaElement;
    const set = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!;
    set.call(textarea, "Welcome everyone");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.focus();
    textarea.blur();

    await waitFor(() =>
      expect(
        getNonDeletedElements(h.app.getSceneElements()).find(
          (el) => el.id === frame.id,
        )?.customData?.director?.notes,
      ).toBe("Welcome everyone"),
    );

    await act(async () => {
      Keyboard.undo();
    });
    await waitFor(() =>
      expect(
        getNonDeletedElements(h.app.getSceneElements()).find(
          (el) => el.id === frame.id,
        )?.customData?.director,
      ).toBeUndefined(),
    );
  });

  it("persists a manual order and resets it", async () => {
    const a = addFrame("1. A", 0);
    const b = addFrame("2. B", 200);
    const c = addFrame("3. C", 400);

    toggle();
    await waitFor(() => expect(shotIds()).toHaveLength(3));

    h.app.syncActionResult(h.app.director.reorder([c.id, a.id, b.id]));
    await waitFor(() => expect(shotIds()).toEqual([c.id, a.id, b.id]));
    expect(h.app.director.isManualOrder()).toBe(true);

    Keyboard.undo();
    await waitFor(() => expect(shotIds()).toEqual([a.id, b.id, c.id]));
  });

  it("exports a self-contained page with the scene in one SVG", async () => {
    const rect = API.createElement({
      type: "rectangle",
      x: 150,
      y: 50,
      width: 20,
      height: 20,
    });
    API.setElements([rect]);
    addFrame("1. Intro", 0, { child: true });

    const html = await buildDirectorWebPage({
      elements: h.app.getSceneElements(),
      appState: h.state,
      files: {},
      frames: h.app.director.getShots(),
      settings: h.app.director.getSettings(),
      name: "Deck",
    });

    // whole scene, one inline SVG
    expect(html).toContain("<svg");
    expect(html).toContain('id="director-data"');
    expect(html).not.toMatch(/<script[^>]+src=/i);
    expect(html).not.toMatch(/<link\b/i);
    // the page crops the scene with a 200 unit margin: scene (0, 0) is
    // SVG (200, 200), so the shot camera sits exactly on its frame
    const data = JSON.parse(
      html.split('id="director-data">')[1].split("</script>")[0],
    );
    expect(data.shots[0]).toMatchObject({
      x: 200,
      y: 200,
      width: 100,
      height: 80,
    });
    expect(data.shots[0].notes).toBe("");
    // content spans x 0..170 and y 0..80, plus the margin on each side
    expect([data.width, data.height]).toEqual([570, 480]);

    // a root element at scene (150, 50) is drawn at 150 + 200, 50 + 200
    const pageSvg = html.slice(html.indexOf("<svg"), html.indexOf("</svg>"));
    expect(pageSvg).toMatch(/transform="translate\(350 250\)/);
    expect(pageSvg).toContain('viewBox="0 0 570 480"');
    // the stage holds exactly one SVG (the whole scene), no per-shot copies.
    // The player script builds its own small icons, so count inside the stage.
    const stage = html.slice(
      html.indexOf('id="director-world">'),
      html.indexOf('id="director-spot"'),
    );
    expect(stage.match(/<svg/g)).toHaveLength(1);
  });
});
