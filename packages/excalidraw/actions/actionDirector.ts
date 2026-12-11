import { KEYS } from "@excalidraw/common";

import { register } from "./register";

import type { Action } from "./types";

/** Only offered when the host doesn't control view mode itself. */
const directorPredicate: Action["predicate"] = (
  elements,
  appState,
  appProps,
  app,
) =>
  typeof appProps.viewModeEnabled === "undefined" && app.isInteractionEnabled();

export const actionToggleDirectorMode = register({
  name: "toggleDirectorMode",
  // action labels are translation keys, resolved by whoever renders them
  label: (_elements, _appState, app) =>
    app.director.getState().active ? "director.exit" : "director.title",
  keywords: ["present", "presentation", "slides", "storyboard", "speaker"],
  viewMode: true,
  trackEvent: { category: "menu" },
  predicate: directorPredicate,
  perform: (_elements, appState, _value, app) => app.director.toggle(),
  /** Ctrl/Cmd+Alt+P — no other editor shortcut uses it */
  keyTest: (event) =>
    !!event[KEYS.CTRL_OR_CMD] &&
    event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === KEYS.P,
});
