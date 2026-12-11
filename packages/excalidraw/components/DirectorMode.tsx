import clsx from "clsx";

import React from "react";

import { sceneCoordsToViewportCoords } from "@excalidraw/common";

import { exportDirectorWebPage } from "../director/exportDirectorWebPage";
import { getDirectorShot, type DirectorFrame } from "../director/directorData";
import { useI18n } from "../i18n";
import { exportScene, getExportConfigFromAppState } from "../scene/export";

import { useApp } from "./App.context";
import {
  directorNextIcon,
  directorPauseIcon,
  directorPrevIcon,
  playerPlayIcon,
} from "./icons";

import "./DirectorMode.scss";

import type { DirectorState } from "../director/DirectorController";
import type { DirectorSettings } from "../director/directorData";

/** breathing room (screen px) between the spotlight hole and the frame */
const SPOT_PADDING = 12;

const useDirectorState = () => {
  const app = useApp();
  const [state, setState] = React.useState(app.director.getState);

  React.useEffect(
    () => app.director.subscribe(() => setState(app.director.getState())),
    [app],
  );

  return state;
};

/** The whole scene exported to a small canvas, used as a shot thumbnail. */
const ShotThumbnail = ({
  frame,
  empty,
}: {
  frame: DirectorFrame;
  empty: boolean;
}) => {
  const app = useApp();
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    if (empty || failed || !containerRef.current) {
      return;
    }
    let cancelled = false;

    exportScene({
      type: "canvas",
      data: {
        elements: app.scene.getNonDeletedElements(),
        appState: app.state,
        files: app.files,
      },
      config: {
        ...getExportConfigFromAppState(app.state),
        exportingFrame: frame,
        padding: 0,
        scale: Math.min(1, 320 / Math.max(frame.width, frame.height)),
      },
    })
      .then((canvas) => {
        if (!cancelled) {
          containerRef.current?.replaceChildren(canvas);
        }
      })
      .catch((error) => {
        console.error("director thumbnail failed", error);
        if (!cancelled) {
          setFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [app, frame, empty, failed]);

  return <div ref={containerRef} className="director-thumb" />;
};

/** Notes of the current shot. Writable only outside playback. */
const ShotNotes = React.memo(
  ({ frame, readOnly }: { frame: DirectorFrame; readOnly: boolean }) => {
    const { t } = useI18n();
    const app = useApp();
    const notes = getDirectorShot(frame).notes ?? "";
    const [value, setValue] = React.useState(notes);

    React.useEffect(() => setValue(notes), [notes]);

    if (readOnly) {
      return (
        <div className="director-notes-text" data-testid="director-notes-text">
          {notes || (
            <span className="director-notes-empty">
              {t("director.noNotes")}
            </span>
          )}
        </div>
      );
    }

    return (
      <textarea
        className="director-notes-input"
        data-testid="director-notes-input"
        value={value}
        placeholder={t("director.notesPlaceholder")}
        spellCheck={false}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.currentTarget.blur();
          }
        }}
        onBlur={() => {
          if (value !== notes) {
            app.syncActionResult(
              app.director.updateShot(frame.id, { notes: value }),
            );
          }
        }}
      />
    );
  },
  (prev, next) =>
    prev.frame.id === next.frame.id &&
    prev.readOnly === next.readOnly &&
    prev.frame.customData?.director?.notes ===
      next.frame.customData?.director?.notes,
);
ShotNotes.displayName = "ShotNotes";

const SpotlightMask = ({ visible, dim }: { visible: boolean; dim: number }) => {
  const app = useApp();
  const holeRef = React.useRef<HTMLDivElement>(null);

  // follows the viewport frame by frame: the frame is static in the scene,
  // so its on-screen rect is the hole
  React.useEffect(() => {
    const update = () => {
      const hole = holeRef.current;
      const frame = app.director.getCurrentFrame();
      if (!hole || !frame) {
        return;
      }
      // scene → viewport: (scene + scroll) * zoom, plus the canvas offset
      const { zoom } = app.state;
      const { x, y } = sceneCoordsToViewportCoords(
        { sceneX: frame.x, sceneY: frame.y },
        app.state,
      );
      hole.style.transform = `translate(${x - SPOT_PADDING}px, ${
        y - SPOT_PADDING
      }px)`;
      hole.style.width = `${frame.width * zoom.value + SPOT_PADDING * 2}px`;
      hole.style.height = `${frame.height * zoom.value + SPOT_PADDING * 2}px`;
    };

    const unsubscribe = app.api.onScrollChange(update);
    update();

    return unsubscribe;
  }, [app]);

  return (
    <div
      className={clsx("director-mask", { "director-mask--on": visible })}
      data-testid="director-spotlight"
      aria-hidden="true"
    >
      <div
        ref={holeRef}
        className="director-mask-hole"
        style={{ boxShadow: `0 0 0 200vmax rgba(0,0,0,${dim / 100})` }}
      />
    </div>
  );
};

const DirectorOverlay = ({
  state,
  settings,
  shots,
}: {
  state: DirectorState;
  settings: DirectorSettings;
  shots: DirectorFrame[];
}) => {
  const { t } = useI18n();
  const app = useApp();
  const director = app.director;

  const [exporting, setExporting] = React.useState(false);
  const [draggingId, setDraggingId] = React.useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = React.useState<string | null>(null);

  const index = director.getShotIndex();
  const current = shots[index];
  const spotlightOn = state.playing && settings.spotlight;
  const elements = app.scene.getNonDeletedElements();

  // once the timeline and notes panel are laid out, they count as UI the
  // camera has to keep clear — so frame the first shot only now
  const isFirstFrame = React.useRef(true);
  React.useLayoutEffect(() => {
    if (isFirstFrame.current) {
      isFirstFrame.current = false;
      director.focusCurrent();
    }
  }, [director]);

  React.useEffect(() => {
    const unsubscribe = app.api.onScrollChange(() =>
      director.handleViewportChange(),
    );
    return unsubscribe;
  }, [app, director]);

  const onExport = async () => {
    setExporting(true);
    try {
      await exportDirectorWebPage({
        elements,
        appState: app.state,
        files: app.files,
        frames: shots,
        settings,
        name: app.getName(),
      });
    } catch (error) {
      console.error("director export failed", error);
      app.api.setToast({ message: t("director.exportFailed"), closable: true });
    } finally {
      setExporting(false);
    }
  };

  const dropShot = (targetId: string) => {
    setDraggingId(null);
    setDropTargetId(null);
    const ids = shots.map((shot) => shot.id);
    const from = ids.indexOf(draggingId ?? "");
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0 || from === to) {
      return;
    }
    ids.splice(from, 1);
    ids.splice(to, 0, draggingId!);
    app.syncActionResult(director.reorder(ids));
  };

  const duplicateNames = new Set(
    shots
      .map((shot) => shot.name)
      .filter((name, i, names) => name && names.indexOf(name) !== i),
  );

  return (
    <>
      <SpotlightMask visible={spotlightOn} dim={settings.dim} />
      <div className="director-layer">
        {state.playing && state.freeCamera && (
          <button
            type="button"
            className="director-back"
            data-testid="director-back-to-shot"
            onClick={() => director.backToCurrentShot()}
          >
            {t("director.backToShot")}
          </button>
        )}

        {settings.notes && (
          <aside
            className="director-notes Island"
            data-viewport-ui="side"
            data-testid="director-notes"
          >
            <div className="director-notes-head">
              <span>{t("director.notes")}</span>
              <span className="director-notes-shot">
                {index + 1} / {shots.length}
              </span>
              <button
                type="button"
                className="director-notes-close"
                aria-label={t("director.hideNotes")}
                title={t("director.hideNotes")}
                onClick={() => director.toggleNotes()}
              >
                ×
              </button>
            </div>
            {current && (
              <ShotNotes
                key={current.id}
                frame={current}
                readOnly={state.playing}
              />
            )}
          </aside>
        )}

        <section
          className="director-timeline Island"
          data-viewport-ui="bottom"
          data-testid="director-timeline"
          aria-label={t("director.timeline")}
        >
          <div className="director-controls">
            <button
              type="button"
              className="director-icon-btn"
              aria-label={t("director.prev")}
              title={t("director.prev")}
              disabled={index <= 0}
              onClick={() => app.syncActionResult(director.prev())}
            >
              {directorPrevIcon}
            </button>
            <button
              type="button"
              className="director-play"
              data-testid="director-play"
              aria-label={
                state.playing ? t("director.pause") : t("director.play")
              }
              aria-pressed={state.playing}
              onClick={() => app.syncActionResult(director.togglePlaying())}
            >
              {state.playing ? directorPauseIcon : playerPlayIcon}
            </button>
            <button
              type="button"
              className="director-icon-btn"
              aria-label={t("director.next")}
              title={t("director.next")}
              disabled={index >= shots.length - 1}
              onClick={() => app.syncActionResult(director.next())}
            >
              {directorNextIcon}
            </button>
            <span className="director-progress" data-testid="director-progress">
              {index + 1} / {shots.length}
            </span>
          </div>

          <div className="director-cards">
            {shots.map((shot, shotIndex) => {
              const empty = !elements.some((el) => el.frameId === shot.id);
              const notes = getDirectorShot(shot).notes;
              return (
                <button
                  type="button"
                  key={shot.id}
                  className={clsx("director-card", {
                    "director-card--current": shotIndex === index,
                    "director-card--dragging": draggingId === shot.id,
                    "director-card--drop": dropTargetId === shot.id,
                  })}
                  data-testid="director-shot"
                  data-shot-id={shot.id}
                  aria-current={shotIndex === index}
                  title={
                    duplicateNames.has(shot.name)
                      ? t("director.duplicateName")
                      : undefined
                  }
                  draggable={!state.playing}
                  onClick={() => app.syncActionResult(director.goTo(shot.id))}
                  onDragStart={(event) => {
                    setDraggingId(shot.id);
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", shot.id);
                  }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setDropTargetId(shot.id);
                  }}
                  onDragLeave={() => {
                    setDropTargetId((id) => (id === shot.id ? null : id));
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    dropShot(shot.id);
                  }}
                  onDragEnd={() => {
                    setDraggingId(null);
                    setDropTargetId(null);
                  }}
                >
                  <ShotThumbnail frame={shot} empty={empty} />
                  <span className="director-card-meta">
                    <span className="director-card-idx">{shotIndex + 1}</span>
                    <span className="director-card-name">
                      {shot.name || t("director.unnamedShot")}
                    </span>
                    {notes && <span className="director-card-dot" />}
                  </span>
                  {empty && (
                    <span className="director-card-empty">
                      {t("director.emptyShot")}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="director-toggles">
            <button
              type="button"
              className="director-chip"
              data-testid="director-spotlight-toggle"
              aria-pressed={settings.spotlight}
              title={t("director.spotlight")}
              onClick={() => director.toggleSpotlight()}
            >
              {t("director.spotlight")}
            </button>
            <input
              type="range"
              className="director-dim"
              data-testid="director-dim"
              min={0}
              max={100}
              step={1}
              value={settings.dim}
              aria-label={t("director.dimming")}
              disabled={!settings.spotlight}
              onChange={(event) => director.setDim(+event.target.value)}
            />
            <button
              type="button"
              className="director-chip"
              data-testid="director-notes-toggle"
              aria-pressed={settings.notes}
              title={`${t("director.notes")} (N)`}
              onClick={() => director.toggleNotes()}
            >
              {t("director.notes")}
            </button>
            {director.isManualOrder() && (
              <button
                type="button"
                className="director-chip"
                data-testid="director-reset-order"
                title={t("director.resetOrderHint")}
                onClick={() => app.syncActionResult(director.resetOrder())}
              >
                {t("director.resetOrder")}
              </button>
            )}
            <button
              type="button"
              className="director-chip director-chip--accent"
              data-testid="director-export"
              disabled={exporting}
              onClick={onExport}
            >
              {exporting
                ? t("director.exporting")
                : t("director.exportWebPage")}
            </button>
            <button
              type="button"
              className="director-chip"
              data-testid="director-exit"
              title={`${t("director.exit")} (Esc)`}
              onClick={() => app.syncActionResult(director.exit())}
            >
              {t("director.exit")}
            </button>
          </div>
        </section>
      </div>
    </>
  );
};

export const DirectorMode = () => {
  const app = useApp();
  const state = useDirectorState();
  // phone layouts don't have room for the timeline
  const isPhone = app.editorInterface.formFactor === "phone";

  if (!state.active || isPhone) {
    return null;
  }

  const shots = app.director.getShots();
  if (!shots.length) {
    return null;
  }

  return (
    <DirectorOverlay
      state={state}
      settings={app.director.getSettings()}
      shots={shots}
    />
  );
};

export default DirectorMode;
