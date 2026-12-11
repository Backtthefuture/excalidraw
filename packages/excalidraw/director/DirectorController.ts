import { Emitter, isWritableElement, KEYS } from "@excalidraw/common";

import { CaptureUpdateAction } from "@excalidraw/history";

import { t } from "../i18n";

import {
  getDirectorFrames,
  getDirectorShot,
  loadDirectorSettings,
  saveDirectorSettings,
  sortDirectorFrames,
  type DirectorFrame,
  type DirectorSettings,
  type DirectorShot,
} from "./directorData";

import type { ActionManager } from "../actions/manager";

import type { AppState, AppClassProperties } from "../types";
import type { ActionResult } from "../actions/types";

export type DirectorState = {
  active: boolean;
  /** playback state: camera push + spotlight, notes read-only */
  playing: boolean;
  currentId: string | null;
  /** the user moved the viewport away from the current shot */
  freeCamera: boolean;
};

const INACTIVE_STATE: DirectorState = {
  active: false,
  playing: false,
  currentId: null,
  freeCamera: false,
};

type EnterSnapshot = Pick<
  AppState,
  "scrollX" | "scrollY" | "zoom" | "viewModeEnabled" | "openSidebar"
>;

const NOOP: ActionResult = { captureUpdate: CaptureUpdateAction.NEVER };

/** The slice of the editor the controller depends on. */
export type DirectorHost = Pick<
  AppClassProperties,
  | "ownerWindow"
  | "viewport"
  | "state"
  | "syncActionResult"
  | "scene"
  | "api"
  | "setActiveTool"
> & { actionManager: ActionManager };

/**
 * Turns the scene's frames into a playable storyboard: ordering, the current
 * shot, the playback state machine and the deck-level settings. The React UI
 * (`components/DirectorMode`) renders from it; actions call into it.
 */
export class DirectorController {
  private host: DirectorHost;

  private state: DirectorState = { ...INACTIVE_STATE };

  private settings: DirectorSettings;

  /** viewport & UI state from before entering, restored on exit */
  private enterSnapshot: EnterSnapshot | null = null;

  /** whether notes or order were changed during this session */
  private dirty = false;

  /** while the camera animation runs, viewport changes are ours, not the user's */
  private cameraMovingUntil = 0;

  private unsubscribeScene: (() => void) | null = null;

  private stateChangeEmitter = new Emitter<[]>();

  constructor(host: DirectorHost) {
    this.host = host;
    this.settings = loadDirectorSettings(host.ownerWindow.localStorage);
  }

  subscribe = (cb: () => void) => this.stateChangeEmitter.on(cb);

  destroy = () => {
    this.unsubscribeScene?.();
    this.unsubscribeScene = null;
    this.stateChangeEmitter.clear();
  };

  getState = () => this.state;

  getSettings = () => this.settings;

  /** Frames of the timeline in play order. */
  getShots = (): DirectorFrame[] =>
    sortDirectorFrames(
      getDirectorFrames(this.host.scene.getNonDeletedElements()),
    );

  getCurrentFrame = (): DirectorFrame | null => {
    const { currentId } = this.state;
    return this.getShots().find((frame) => frame.id === currentId) ?? null;
  };

  private emit() {
    this.state = { ...this.state };
    this.stateChangeEmitter.trigger();
  }

  private update(partial: Partial<DirectorState>) {
    this.state = { ...this.state, ...partial };
    this.emit();
  }

  private updateSettings(partial: Partial<DirectorSettings>) {
    this.settings = { ...this.settings, ...partial };
    saveDirectorSettings(this.host.ownerWindow.localStorage, this.settings);
    this.emit();
  }

  // ------------------------------------------------------------------
  // enter / exit
  // ------------------------------------------------------------------

  toggle = (): ActionResult => (this.state.active ? this.exit() : this.enter());

  enter = (): ActionResult => {
    if (this.state.active) {
      return NOOP;
    }
    const { host: app } = this;
    const appState = app.state;

    if (!this.getShots().length) {
      app.api.setToast({
        message: t("director.noFrames"),
        closable: true,
        action: {
          label: t("director.openFrameTool"),
          onClick: () => {
            app.setActiveTool({ type: "frame" });
          },
        },
      });
      return NOOP;
    }

    this.enterSnapshot = {
      scrollX: appState.scrollX,
      scrollY: appState.scrollY,
      zoom: appState.zoom,
      viewModeEnabled: appState.viewModeEnabled,
      openSidebar: appState.openSidebar,
    };
    this.dirty = false;

    this.unsubscribeScene = app.api.onChange(() => this.syncWithScene());

    this.update({
      active: true,
      playing: false,
      freeCamera: false,
      currentId: this.getShots()[0].id,
    });

    return {
      appState: {
        ...appState,
        // the canvas is read-only while directing
        viewModeEnabled: true,
        openSidebar: null,
        selectedElementIds: {},
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    };
  };

  exit = (): ActionResult => {
    if (!this.state.active) {
      return NOOP;
    }
    this.unsubscribeScene?.();
    this.unsubscribeScene = null;

    const snapshot = this.enterSnapshot;
    const wasDirty = this.dirty;
    this.enterSnapshot = null;
    this.dirty = false;
    this.state = { ...INACTIVE_STATE };

    // stop the camera animation before the viewport is restored
    this.host.viewport.setViewport(null);

    this.stateChangeEmitter.trigger();

    // the toast travels with the returned appState: a separate setToast()
    // would be queued first and then overwritten by this stale appState
    return {
      appState: {
        ...this.host.state,
        ...snapshot,
        toast: wasDirty
          ? { message: t("director.exitSaved"), closable: true }
          : this.host.state.toast,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    };
  };

  /** Keeps the timeline in sync with scene changes (collab, undo, deletion). */
  private syncWithScene() {
    if (!this.state.active) {
      return;
    }
    const shots = this.getShots();
    if (!shots.length) {
      this.host.syncActionResult(this.exit());
      return;
    }
    if (!shots.some((frame) => frame.id === this.state.currentId)) {
      this.update({ currentId: shots[0].id });
    } else {
      this.emit();
    }
  }

  // ------------------------------------------------------------------
  // playback
  // ------------------------------------------------------------------

  setPlaying = (playing: boolean): ActionResult => {
    if (!this.state.active || !this.getShots().length) {
      return NOOP;
    }
    this.update({ playing, freeCamera: false });
    // entering playback always re-frames the current shot
    if (playing) {
      this.focusCurrent();
    }
    return NOOP;
  };

  togglePlaying = () => this.setPlaying(!this.state.playing);

  goTo = (id: string): ActionResult => {
    if (!this.state.active) {
      return NOOP;
    }
    const frame = this.getShots().find((shot) => shot.id === id);
    if (!frame) {
      return NOOP;
    }
    this.update({ currentId: id, freeCamera: false });
    this.focusCurrent();
    return NOOP;
  };

  goToIndex = (index: number): ActionResult => {
    const shot = this.getShots()[index];
    return shot ? this.goTo(shot.id) : NOOP;
  };

  next = (): ActionResult => this.goToIndex(this.getShotIndex() + 1);

  prev = (): ActionResult => this.goToIndex(this.getShotIndex() - 1);

  first = (): ActionResult => this.goToIndex(0);

  last = (): ActionResult => this.goToIndex(this.getShots().length - 1);

  getShotIndex = () =>
    this.getShots().findIndex((frame) => frame.id === this.state.currentId);

  /** Moves the camera onto the current shot (unless the user took it over). */
  focusCurrent = (animation = true) => {
    const frame = this.getCurrentFrame();
    if (!frame) {
      return;
    }
    const shot = getDirectorShot(frame);
    const duration = animation ? this.settings.transition : 0;

    this.host.viewport.setViewport({
      target: frame,
      fit: shot.camera?.fit ?? "contain",
      animation: duration ? { duration } : false,
      // the padding is in screen px here (an approximation of the
      // scene-unit padding, which depends on the resulting zoom)
      offsets: { ui: { padding: 24 + (shot.camera?.padding ?? 0) } },
    });
    this.cameraMovingUntil = duration
      ? this.host.ownerWindow.performance.now() + duration + 80
      : 0;
  };

  backToCurrentShot = () => {
    this.update({ freeCamera: false });
    this.focusCurrent();
  };

  /**
   * Viewport follower, called from `onScrollChange`. Outside of our own
   * camera animation, a viewport change during playback is the user panning
   * or zooming — which switches to a free camera.
   */
  handleViewportChange = () => {
    if (
      this.state.active &&
      this.state.playing &&
      !this.state.freeCamera &&
      this.host.ownerWindow.performance.now() > this.cameraMovingUntil
    ) {
      this.update({ freeCamera: true });
    }
  };

  toggleSpotlight = () => {
    this.updateSettings({ spotlight: !this.settings.spotlight });
  };

  toggleNotes = () => {
    this.updateSettings({ notes: !this.settings.notes });
  };

  setDim = (dim: number) => {
    this.updateSettings({ dim: Math.min(100, Math.max(0, dim)) });
  };

  // ------------------------------------------------------------------
  // shot data (notes, order)
  // ------------------------------------------------------------------

  private writeShot(frame: DirectorFrame, shot: DirectorShot): ActionResult {
    const rest = { ...frame.customData };
    if (Object.keys(shot).length > 1) {
      rest.director = shot;
    } else {
      // only the version marker is left
      delete rest.director;
    }
    this.host.api.mutateElement(frame, { customData: rest });
    this.dirty = true;
    this.emit();

    return {
      elements: this.host.scene.getNonDeletedElements(),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  }

  updateShot = (
    id: string,
    patch: Partial<Omit<DirectorShot, "v">>,
  ): ActionResult => {
    const frame = this.getShots().find((shot) => shot.id === id);
    if (!frame) {
      return NOOP;
    }
    return this.writeShot(frame, { ...getDirectorShot(frame), ...patch, v: 1 });
  };

  /** Persists a manual order; `ids` lists every shot in its new position. */
  reorder = (ids: readonly string[]): ActionResult => {
    const frames = this.getShots();
    if (ids.length !== frames.length) {
      return NOOP;
    }
    let result: ActionResult = NOOP;
    frames.forEach((frame) => {
      result = this.writeShot(frame, {
        ...getDirectorShot(frame),
        order: ids.indexOf(frame.id) + 1,
        v: 1,
      });
    });
    this.emit();
    return result;
  };

  /** Drops every manual `order`, returning to the automatic order. */
  resetOrder = (): ActionResult => {
    let result: ActionResult = NOOP;
    this.getShots().forEach((frame) => {
      const shot = getDirectorShot(frame);
      if (shot.order === undefined) {
        return;
      }
      delete shot.order;
      result = this.writeShot(frame, shot);
    });
    this.emit();
    return result;
  };

  isManualOrder = () => {
    const shots = this.getShots();
    return (
      shots.length > 0 &&
      shots.every(
        (frame) => typeof frame.customData?.director?.order === "number",
      )
    );
  };

  // ------------------------------------------------------------------
  // keyboard
  // ------------------------------------------------------------------

  /**
   * Keyboard of the mode layer. Runs before the editor's own handling (page
   * scrolling on PageUp/PageDown, tool switching, …), which would otherwise
   * claim the same keys. Returns whether the event was consumed.
   */
  handleKeyDown = (event: KeyboardEvent | React.KeyboardEvent): boolean => {
    if (!this.state.active) {
      return false;
    }

    const target = event.target as HTMLElement | null;
    const inNotes = !!target && isWritableElement(target);
    const onButton = target?.tagName === "BUTTON";

    // Escape leaves the notes editor without leaving the mode
    if (inNotes) {
      return false;
    }

    // the editor blocks undo/redo in view mode; notes and order are still
    // element changes, so route history through here
    if (event[KEYS.CTRL_OR_CMD] && event.key.toLowerCase() === KEYS.Z) {
      this.host.actionManager.executeAction(
        event.shiftKey
          ? this.host.actionManager.actions.redo
          : this.host.actionManager.actions.undo,
        "ui",
      );
      event.preventDefault();
      event.stopPropagation();
      return true;
    }

    if (event[KEYS.CTRL_OR_CMD] || event.altKey || event.metaKey) {
      return false;
    }

    let action: ActionResult | null = null;

    switch (event.key) {
      case KEYS.ESCAPE:
        action = this.exit();
        break;
      case KEYS.ARROW_RIGHT:
      case KEYS.PAGE_DOWN:
        action = this.next();
        break;
      case KEYS.ARROW_LEFT:
      case KEYS.PAGE_UP:
        action = this.prev();
        break;
      case "Home":
        action = this.first();
        break;
      case "End":
        action = this.last();
        break;
      case KEYS.SPACE:
        // a focused control handles Space as a click
        if (onButton) {
          return false;
        }
        action = this.state.playing ? this.next() : this.setPlaying(true);
        break;
      case KEYS.N:
        this.toggleNotes();
        break;
      case KEYS.S:
        this.toggleSpotlight();
        break;
      default:
        return false;
    }

    event.preventDefault();
    event.stopPropagation();

    if (action) {
      this.host.syncActionResult(action);
    }

    return true;
  };
}
