/**
 * Source of the player embedded into the exported presentation page
 * (`exportDirectorWebPage`). It is plain, dependency-free JavaScript: the
 * page must run from `file://` without any network access.
 */

export const PLAYER_CSS = `
:root {
  --ink-900: #14110f; --ink-800: #1f1b17; --ink-600: #3b342d;
  --ink-500: #5d544a; --ink-200: #d2cabd; --text: #f4eee5;
  --text-sub: #a9a094; --amber: #f2a33a; --amber-ink: #2b1c05;
  --ease: cubic-bezier(.2, .7, .2, 1);
  --radius: 10px;
  --shadow: 0 18px 40px -18px rgba(0, 0, 0, .7);
}
*, *::before, *::after { box-sizing: border-box; }
html, body { height: 100%; }
body {
  margin: 0; background: var(--ink-900); color: var(--text);
  font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
  overflow: hidden; display: grid; grid-template-rows: auto 1fr auto;
}
button, input { font: inherit; color: inherit; }
button { cursor: pointer; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--amber); outline-offset: 2px; }
[hidden] { display: none !important; }

#director-top {
  display: flex; align-items: center; gap: 12px;
  padding: 10px 16px; border-bottom: 1px solid rgba(255, 255, 255, .07);
}
#director-brand { font-weight: 600; }
#director-brand::before {
  content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 10px;
  border-radius: 50%; background: #e5484d; vertical-align: 1px;
}
#director-progress {
  margin-left: auto; font-variant-numeric: tabular-nums; color: var(--text-sub);
}

/* the notes panel is absolutely positioned and takes no grid row, so the
   stage and the control bar are pinned to their rows explicitly */
#director-stage { grid-row: 2; min-height: 0; position: relative; overflow: hidden; background: #f3eee5; }
#director-world {
  position: absolute; left: 0; top: 0; transform-origin: 0 0;
  will-change: transform;
}
#director-world svg { display: block; width: 100%; height: 100%; }
#director-spot {
  position: absolute; pointer-events: none; opacity: 0;
  border-radius: 6px; transition: opacity .22s var(--ease);
}
#director-spot.on { opacity: 1; }

#director-notes {
  position: absolute; top: 16px; right: 16px; width: 320px; max-height: calc(100% - 32px);
  display: flex; flex-direction: column; overflow: hidden;
  background: rgba(25, 22, 19, .95); border: 1px solid rgba(255, 255, 255, .09);
  border-radius: var(--radius); box-shadow: var(--shadow);
}
#director-notes h2 {
  margin: 0; padding: 10px 14px; font-size: 12px; font-weight: 600;
  letter-spacing: .04em; text-transform: uppercase; color: var(--text-sub);
  border-bottom: 1px solid rgba(255, 255, 255, .07);
}
#director-notes-text {
  padding: 14px; overflow: auto; white-space: pre-wrap; overflow-wrap: break-word;
  font-size: 15px; line-height: 1.7;
}
#director-notes-text:empty::before { content: attr(data-placeholder); color: var(--text-sub); }

#director-bar {
  grid-row: 3;
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 14px;
  align-items: center; padding: 10px 12px; margin: 0 16px 16px;
  background: rgba(25, 22, 19, .95); border: 1px solid rgba(255, 255, 255, .09);
  border-radius: var(--radius); box-shadow: var(--shadow);
}
.director-controls, .director-toggles { display: flex; align-items: center; gap: 6px; }
.icon-btn {
  display: grid; place-items: center; width: 36px; height: 36px; padding: 0;
  border: 0; border-radius: 6px; background: transparent;
}
.icon-btn:hover { background: rgba(255, 255, 255, .08); }
.icon-btn:disabled { opacity: .4; cursor: not-allowed; }
.icon-btn svg { display: block; }
#director-play {
  width: 44px; height: 44px; border: 0; border-radius: 50%;
  background: var(--amber); color: var(--amber-ink);
}
#director-play:active { transform: scale(.95); }
.chip {
  display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 10px;
  border: 1px solid rgba(255, 255, 255, .14); border-radius: 999px;
  background: transparent; color: var(--text-sub); white-space: nowrap;
}
.chip:hover { background: rgba(255, 255, 255, .06); }
.chip[aria-pressed="true"] { border-color: var(--amber); color: var(--text); background: rgba(242, 163, 58, .14); }
input[type="range"] { width: 92px; }

#director-cards { display: flex; gap: 8px; overflow-x: auto; padding: 2px; scrollbar-width: thin; }
.card {
  flex: 0 0 112px; display: grid; gap: 5px; padding: 6px; text-align: left;
  border: 1px solid rgba(255, 255, 255, .09); border-radius: 8px; background: var(--ink-800);
}
.card:hover { border-color: rgba(255, 255, 255, .22); }
.card[aria-current="true"] { border-color: var(--amber); }
.card-map { position: relative; height: 54px; border-radius: 5px; background: rgba(255, 255, 255, .06); }
.card-map i { position: absolute; background: rgba(242, 163, 58, .35); border: 1px solid var(--amber); }
.card-meta { display: flex; gap: 6px; font-size: 12px; }
.card-idx { color: var(--amber); font-weight: 600; }
.card-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

@media (max-width: 900px) {
  #director-bar { grid-template-columns: 1fr; }
  #director-notes { top: auto; bottom: 16px; left: 16px; right: 16px; width: auto; max-height: 34%; }
}
@media (prefers-reduced-motion: reduce) {
  #director-spot { transition: none; }
}
`;

export const PLAYER_MARKUP =
  '<header id="director-top">' +
  '<span id="director-brand"></span>' +
  '<span id="director-progress"></span>' +
  '<button class="icon-btn" id="director-fullscreen"></button>' +
  "</header>\n" +
  '<aside id="director-notes"><h2></h2><div id="director-notes-text"></div></aside>\n' +
  '<section id="director-bar">' +
  '<div class="director-controls">' +
  '<button class="icon-btn" id="director-prev"></button>' +
  '<button id="director-play"></button>' +
  '<button class="icon-btn" id="director-next"></button>' +
  "</div>" +
  '<div id="director-cards"></div>' +
  '<div class="director-toggles">' +
  '<button class="chip" id="director-spot-toggle"></button>' +
  '<input type="range" id="director-dim" min="0" max="100" step="1">' +
  '<button class="chip" id="director-notes-toggle"></button>' +
  "</div>" +
  "</section>\n";

/**
 * No template literals and no `${` in here: the string is embedded with
 * `String.raw` below and must not be interpolated.
 */
const PLAYER_JS = String.raw`
(function () {
  "use strict";
  var data = JSON.parse(document.getElementById("director-data").textContent);
  var L = data.labels;
  var shots = data.shots;
  var MAX_ZOOM = 4;
  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function $(id) { return document.getElementById(id); }
  function text(node, value) { node.textContent = value; }
  function icon(name) {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"' +
      ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      ICONS[name] + "</svg>";
  }

  var stage = $("director-stage");
  var world = $("director-world");
  var spot = $("director-spot");
  world.style.width = data.width + "px";
  world.style.height = data.height + "px";

  var state = {
    index: 0,
    playing: true,
    spotlight: data.spotlight,
    notes: data.notes,
    dim: data.dim,
  };
  /** viewport: screen = (svg + scroll) * zoom */
  var camera = null;
  var rafId = 0;

  // ---- camera ---------------------------------------------------------

  function insets() {
    var right = 0;
    if (state.notes && window.innerWidth > 900) {
      right = $("director-notes").getBoundingClientRect().width + 32;
    }
    return { top: 16, right: right, bottom: 16, left: 16 };
  }

  function fitCamera(shot) {
    var ins = insets();
    var pad = 24 + shot.padding;
    var availW = stage.clientWidth - ins.left - ins.right;
    var availH = stage.clientHeight - ins.top - ins.bottom;
    var zoom = Math.min(
      (availW - pad * 2) / shot.width,
      (availH - pad * 2) / shot.height
    );
    zoom = Math.min(Math.max(zoom, 0.05), MAX_ZOOM);
    if (shot.fit === "scale-down") {
      zoom = Math.min(zoom, 1);
    }
    return {
      zoom: zoom,
      sx: ins.left + (availW - shot.width * zoom) / 2 - shot.x * zoom,
      sy: ins.top + (availH - shot.height * zoom) / 2 - shot.y * zoom,
    };
  }

  /** Straight screen trajectories: geometric zoom, affine pan. */
  function interpolate(from, to, factor) {
    if (factor >= 1) {
      return to;
    }
    var zoom = from.zoom * Math.pow(to.zoom / from.zoom, factor);
    var m = to.zoom === from.zoom
      ? factor
      : (zoom - from.zoom) / (to.zoom - from.zoom);
    return {
      zoom: zoom,
      sx: ((1 - m) * from.sx * from.zoom + m * to.sx * to.zoom) / zoom,
      sy: ((1 - m) * from.sy * from.zoom + m * to.sy * to.zoom) / zoom,
    };
  }

  function apply(view) {
    world.style.transform =
      "translate(" + view.sx + "px," + view.sy + "px) scale(" + view.zoom + ")";
    var shot = shots[state.index];
    spot.style.left = shot.x * view.zoom + view.sx + "px";
    spot.style.top = shot.y * view.zoom + view.sy + "px";
    spot.style.width = shot.width * view.zoom + "px";
    spot.style.height = shot.height * view.zoom + "px";
  }

  function goTo(index, animate) {
    if (index < 0 || index >= shots.length) {
      return;
    }
    state.index = index;
    var shot = shots[index];
    var to = fitCamera(shot);
    var from = camera;
    cancelAnimationFrame(rafId);

    if (!animate || !data.transition || reducedMotion || !from) {
      camera = to;
      apply(to);
    } else {
      var started = performance.now();
      var step = function (now) {
        var progress = Math.min((now - started) / data.transition, 1);
        var eased = 1 - Math.pow(1 - progress, 3);
        camera = interpolate(from, to, eased);
        apply(camera);
        if (progress < 1) {
          rafId = requestAnimationFrame(step);
        }
      };
      rafId = requestAnimationFrame(step);
    }
    render();
  }

  function startPlayback() {
    state.playing = true;
    goTo(state.index, false);
  }

  function stopPlayback() {
    state.playing = false;
    render();
  }

  // ---- rendering ------------------------------------------------------

  function renderSpotlight() {
    var shot = shots[state.index];
    spot.className = state.spotlight && state.playing ? "on" : "";
    spot.style.boxShadow =
      "0 0 0 200vmax rgba(0,0,0," + shot.dim / 100 + ")";
  }

  function render() {
    var shot = shots[state.index];
    var atEnd = state.index === shots.length - 1;
    var atStart = state.index === 0;

    text($("director-progress"), state.index + 1 + " / " + shots.length);
    $("director-prev").disabled = atStart;
    $("director-next").disabled = atEnd;
    $("director-play").innerHTML = icon(state.playing ? "pause" : "play");
    $("director-play").setAttribute("aria-label", state.playing ? L.pause : L.play);
    $("director-next").setAttribute("aria-label", L.next);
    $("director-prev").setAttribute("aria-label", L.prev);

    var cards = $("director-cards").children;
    for (var i = 0; i < cards.length; i++) {
      cards[i].setAttribute("aria-current", i === state.index ? "true" : "false");
    }
    var current = cards[state.index];
    if (current && current.scrollIntoView) {
      current.scrollIntoView({ block: "nearest", inline: "nearest" });
    }

    $("director-notes").hidden = !state.notes;
    var notesText = shot.notes;
    var notesBody = $("director-notes-text");
    notesBody.dataset.placeholder = L.noNotes;
    text(notesBody, notesText);
    text($("director-notes").querySelector("h2"), (state.index + 1) + ". " + shot.name);

    text($("director-spot-toggle"), L.spotlight);
    $("director-spot-toggle").setAttribute("aria-pressed", state.spotlight ? "true" : "false");
    text($("director-notes-toggle"), L.notes);
    $("director-notes-toggle").setAttribute("aria-pressed", state.notes ? "true" : "false");
    $("director-dim").value = state.dim;
    $("director-dim").setAttribute("aria-label", L.dimming);
    $("director-dim").disabled = !state.spotlight;

    renderSpotlight();
  }

  function buildCards() {
    var list = $("director-cards");
    shots.forEach(function (shot, index) {
      var card = document.createElement("button");
      card.className = "card";
      card.setAttribute("type", "button");
      card.innerHTML =
        '<span class="card-map"><i></i></span>' +
        '<span class="card-meta"><span class="card-idx"></span>' +
        '<span class="card-name"></span></span>';
      text(card.querySelector(".card-idx"), index + 1);
      text(card.querySelector(".card-name"), shot.name);
      card.setAttribute("aria-label", (index + 1) + ". " + shot.name);
      var rect = card.querySelector("i");
      rect.style.left = shot.x / data.width * 100 + "%";
      rect.style.top = shot.y / data.height * 100 + "%";
      rect.style.width = shot.width / data.width * 100 + "%";
      rect.style.height = shot.height / data.height * 100 + "%";
      card.addEventListener("click", function () {
        state.playing = true;
        goTo(index, true);
      });
      list.appendChild(card);
    });
  }

  // ---- input ----------------------------------------------------------

  function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        document.exitFullscreen();
      } else {
        document.documentElement.requestFullscreen();
      }
    } catch (error) {
      // fullscreen is unavailable in some embedders; playback goes on
    }
  }

  document.addEventListener("keydown", function (event) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    var onButton = event.target && event.target.tagName === "BUTTON";
    switch (event.key) {
      case "ArrowRight":
      case "PageDown":
        goTo(state.index + 1, true);
        break;
      case "ArrowLeft":
      case "PageUp":
        goTo(state.index - 1, true);
        break;
      case "Home":
        goTo(0, true);
        break;
      case "End":
        goTo(shots.length - 1, true);
        break;
      case " ":
        // a focused control handles Space as a click
        if (onButton) {
          return;
        }
        if (state.playing) {
          goTo(state.index + 1, true);
        } else {
          startPlayback();
        }
        break;
      case "Escape":
        stopPlayback();
        break;
      case "n":
        state.notes = !state.notes;
        goTo(state.index, false);
        break;
      case "s":
        state.spotlight = !state.spotlight;
        render();
        break;
      default:
        return;
    }
    event.preventDefault();
  });

  $("director-prev").addEventListener("click", function () {
    goTo(state.index - 1, true);
  });
  $("director-next").addEventListener("click", function () {
    goTo(state.index + 1, true);
  });
  $("director-play").addEventListener("click", function () {
    if (state.playing) {
      stopPlayback();
    } else {
      startPlayback();
    }
  });
  $("director-spot-toggle").addEventListener("click", function () {
    state.spotlight = !state.spotlight;
    render();
  });
  $("director-notes-toggle").addEventListener("click", function () {
    state.notes = !state.notes;
    goTo(state.index, false);
  });
  $("director-dim").addEventListener("input", function (event) {
    state.dim = Number(event.target.value);
    shots[state.index].dim = state.dim;
    renderSpotlight();
  });
  $("director-fullscreen").addEventListener("click", toggleFullscreen);
  window.addEventListener("resize", function () {
    goTo(state.index, false);
  });

  // ---- boot -----------------------------------------------------------

  var ICONS = {
    play: '<path d="M7 4v16l13 -8z" fill="currentColor"></path>',
    pause: '<path d="M7 5v14M17 5v14"></path>',
    prev: '<path d="M15 6l-6 6l6 6"></path>',
    next: '<path d="M9 6l6 6l-6 6"></path>',
    fullscreen: '<path d="M8 3H5a2 2 0 0 0 -2 2v3m18 0V5a2 2 0 0 0 -2 -2h-3m0 18h3a2 2 0 0 0 2 -2v-3M3 16v3a2 2 0 0 0 2 2h3"></path>',
  };

  $("director-fullscreen").innerHTML = icon("fullscreen");
  $("director-fullscreen").setAttribute("aria-label", L.fullscreen);
  $("director-prev").innerHTML = icon("prev");
  $("director-next").innerHTML = icon("next");
  $("director-brand").textContent = L.title;

  buildCards();
  startPlayback();
})();
`;

export const PLAYER_SCRIPT = PLAYER_JS;
