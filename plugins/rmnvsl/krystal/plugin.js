/*\
title: $:/plugins/rmnvsl/krystal/plugin.js
type: application/javascript
module-type: startup

Sets plugin behavior. Everything here is active only while the Krystal layout
($:/plugins/rmnvsl/krystal/layout) is selected, other layouts are left untouched.

\*/

"use strict";

const {
  REMOVING_TIDDLER_CLASS,
  RIVER_CHANGE_EVENT,
  isCoreSupported,
  isHorizontal,
  isOpening,
  isRiverAnimating,
  scrollRiverTo,
  updateStackPositions,
} = require("$:/plugins/rmnvsl/krystal/utils.js");

const STORY_TIDDLER_TITLE = "$:/StoryList";
const HISTORY_TIDDLER_TITLE = "$:/HistoryList";
// Title of the maximized tiddler, see classfilter-maximized.tid
const MAXIMIZED_TIDDLER_TITLE = "$:/temp/rmnvsl/krystal/maximized";
const LAYOUT_TIDDLER_TITLE = "$:/layout";
const KRYSTAL_LAYOUT_TITLE = "$:/plugins/rmnvsl/krystal/layout";

const PAGE_SELECTOR = ".krystal-page";

const KRYSTAL_CONFIG = {
  close: "$:/plugins/rmnvsl/krystal/config/close",
};

exports.name = "krystal";
exports.platforms = ["browser"];
exports.after = ["render"];
exports.synchronous = true;

exports.startup = function () {
  // Turned off by compatibility.js
  if (!isCoreSupported()) {
    return;
  }

  // Runs at most once per frame, always with the latest scroll position
  const scheduledTiddlerFrameEffects = oncePerFrame(tiddlerFrameEffects);
  // Scrolling the river moves tiddlers, scrolling in a tiddler or the page does not. Scroll events
  // do not bubble, so they are captured.
  window.addEventListener(
    "scroll",
    (event) => {
      if (event.target instanceof Element && event.target.classList.contains("krystal-river")) {
        scheduledTiddlerFrameEffects();
      }
    },
    { capture: true, passive: true }
  );
  window.addEventListener("resize", scheduledTiddlerFrameEffects);

  $tw.rootWidget.addEventListener("tm-maximize", function (event) {
    toggleTiddlerMaximized(event.param);
  });

  $tw.hooks.addHook("th-navigating", closeTiddlersToRight);

  $tw.wiki.addEventListener("change", function (changes) {
    const storyChanged = $tw.utils.hop(changes, STORY_TIDDLER_TITLE);
    const historyChanged = $tw.utils.hop(changes, HISTORY_TIDDLER_TITLE);

    // A maximized tiddler covers the whole river, so it would hide tiddlers being opened or
    // navigated to - it stays maximized only until the story changes
    if (storyChanged || historyChanged) {
      restoreTiddlerMaximized();
    }
  });

  // Any refresh can re-render parts of the page (or all of it, e.g. after switching layouts or
  // changing global macros), which drops the classes set here
  $tw.hooks.addHook("th-page-refreshed", scheduledTiddlerFrameEffects);

  // Tiddlers opened or closed have finished their animation, the focus might have moved meanwhile
  // (e.g. from a closed tiddler to its neighbour, or to an opened one)
  document.addEventListener(RIVER_CHANGE_EVENT, () => {
    scheduledTiddlerFrameEffects();
    requestAnimationFrame(() => revealFocusedTiddler(document.activeElement));
  });

  // After the browser has scrolled the focused element into view itself, which would interrupt
  // smooth scrolling of the river (Safari)
  document.addEventListener("focusin", (event) => {
    requestAnimationFrame(() => revealFocusedTiddler(event.target));
  });

  // A faded tiddler is kept reachable only while it has the focus, see tiddlerFrameEffects. The
  // effects run in the next frame, when the focus has already moved (or stays on the body).
  document.addEventListener("focusout", scheduledTiddlerFrameEffects);

  scheduledTiddlerFrameEffects();
};

function isKrystalLayoutActive() {
  // Exact match, as $:/core/ui/RootTemplate and the templates of the plugin do
  return $tw.wiki.getTiddlerText(LAYOUT_TIDDLER_TITLE, "") === KRYSTAL_LAYOUT_TITLE;
}

function getPage() {
  return isKrystalLayoutActive() ? document.querySelector(PAGE_SELECTOR) : null;
}

function isConfigDisabled(title) {
  return $tw.wiki.getTiddlerText(title, "").trim() === "disable";
}

/*
Scrolls the river to the tiddler with the focus when the focused element is covered by other
tiddlers stacked over it (WCAG 2.4.11 Focus Not Obscured). The browser scrolls focused elements into
view only when they are out of the river, not when they are in it under another tiddler.

Not while tiddlers are being opened or closed: they are not at their place yet, and the river would
scroll to where the focused tiddler is only during the animation. It is checked again once the
animation ends.
*/
function revealFocusedTiddler(element) {
  const page = getPage();
  const river = page && page.querySelector(".krystal-river");

  if (!river || !isHorizontal() || element !== document.activeElement || isRiverAnimating(river)) {
    return;
  }

  const tiddlers = getTiddlerFrames(page);
  const tiddler = tiddlers.find((frame) => frame.contains(element));

  if (tiddler && isCoveredByOtherTiddler(element, tiddler)) {
    scrollRiverTo(tiddler, tiddlers.indexOf(tiddler));
  }
}

// The element at the center of the focused one belongs to another tiddler, or the center is out of
// the viewport (e.g. a tiddler stacked at the right edge, focusable as a scroll container in Firefox)
function isCoveredByOtherTiddler(element, tiddler) {
  const rect = element.getBoundingClientRect();
  const topElement = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);

  return !topElement || !tiddler.contains(topElement);
}

function getTiddlerFrames(page) {
  // Tiddlers being closed are still in the DOM until their animation ends, ignore them
  return Array.from(
    page.querySelectorAll(
      `.tc-story-river > .tc-tiddler-frame:not(.${REMOVING_TIDDLER_CLASS})`
    )
  );
}


/*
Stacks tiddlers on the edges of the river - a tiddler covered by the next one (left edge)
or not fitting into the viewport (right edge) fades out and shows its vertical title.

The state of every tiddler is computed from scratch on each run, so nothing is left over
when tiddlers are closed (e.g. the last remaining tiddler stays faded out).
*/
function tiddlerFrameEffects() {
  const page = getPage();
  const river = page && page.querySelector(".krystal-river");

  if (!river) {
    return;
  }

  // Tiddlers staying in the river, the edges below are computed from their positions in the stack
  // as the stacking offsets in river.css are. Tiddlers being closed are left out.
  const tiddlers = updateStackPositions(river);
  const tiddlersCount = tiddlers.length;

  if (tiddlersCount === 0) {
    return;
  }

  const offset = 100;
  const tiddlerPadding = parseFloat(
    window.getComputedStyle(tiddlers[0]).paddingRight
  );
  const tiddlerWidth = tiddlers[0].offsetWidth;
  const windowWidth = window.innerWidth;

  const states = tiddlers.map((tiddler) => ({
    // Not at its place until its animation ends, then the effects run again (RIVER_CHANGE_EVENT).
    // It starts squeezed under the previous tiddler, which must not fade out as if covered by it.
    opening: isOpening(tiddler),
    // Edit template has no vertical title
    title: tiddler.querySelector(":scope > .krystal-tiddler__title"),
    overlay: false,
    hide: false,
    startActive: false,
    endActive: false,
    // Rotation of the title at the right edge, kept until the tiddler reaches the left edge
    // so the title does not flip while fading out
    end: null,
  }));

  // Tiddlers are stacked only in the horizontal river, below its breakpoint they are laid out
  // vertically and every effect is cleared
  const horizontal = isHorizontal();

  states.forEach((state, i) => {
    if (!horizontal || i === 0 || !state.title || state.opening) {
      return;
    }

    const previousState = states[i - 1];
    const x = tiddlers[i].getBoundingClientRect().left;

    const start = x < offset + i * tiddlerPadding;
    const end =
      x > windowWidth - (offset + (tiddlersCount - i) * tiddlerPadding);
    // Over the previous tiddler stuck at the left edge
    const startOverlay = x < tiddlerWidth + (i - 1) * tiddlerPadding;

    // This tiddler covers the previous one at the left edge
    if (start && previousState.title) {
      previousState.startActive = true;
      previousState.hide = previousState.hide || !end;
    }

    if (start) {
      state.end = false;
    }

    if (end) {
      state.overlay = true;
      state.hide = true;
      state.endActive = true;
      state.end = true;
    } else {
      state.overlay = startOverlay;
    }
  });

  states.forEach((state, i) => {
    const tiddler = tiddlers[i];

    tiddler.classList.toggle("krystal-tiddler__frame--overlay", state.overlay);
    tiddler.classList.toggle("krystal-tiddler__frame--hide", state.hide);

    // Faded content is covered by other tiddlers, keep it away from the keyboard and screen readers,
    // the vertical title stays reachable. Never the tiddler with the focus, it would be lost - e.g. a
    // link followed with the keyboard while the opened tiddler slides over the tiddler with the link
    const inert = state.hide && !tiddler.contains(document.activeElement);

    Array.from(tiddler.children)
      .filter((child) => child !== state.title && child.inert !== inert)
      .forEach((child) => {
        child.inert = inert;
      });

    if (!state.title) {
      return;
    }

    // Title shown at the left edge is never rotated as the one on the right edge
    if (state.startActive) {
      state.end = false;
    }

    state.title.classList.toggle(
      "krystal-tiddler__title--start-active",
      state.startActive
    );
    state.title.classList.toggle(
      "krystal-tiddler__title--end-active",
      state.endActive
    );

    if (state.end !== null) {
      state.title.classList.toggle("krystal-tiddler__title--end", state.end);
    }
  });
}

function closeTiddlersToRight(event) {
  if (!isKrystalLayoutActive() || isConfigDisabled(KRYSTAL_CONFIG.close)) {
    return event;
  }

  const navigateFrom = event.navigateFromTitle;
  const navigateTo = event.navigateTo;

  // Navigating from outside open tiddlers
  if (!navigateFrom) {
    return event;
  }

  const storyTiddler = $tw.wiki.getTiddler(STORY_TIDDLER_TITLE);
  const tiddlers = $tw.wiki.getTiddlerList(STORY_TIDDLER_TITLE);

  // Destination tiddler already open
  if (tiddlers.indexOf(navigateTo) !== -1) {
    return event;
  }

  const currentTiddlerIndex = tiddlers.indexOf(navigateFrom);

  if (currentTiddlerIndex === -1) {
    return event;
  }

  const tiddlersToClose = tiddlers.slice(currentTiddlerIndex + 1);

  if (tiddlersToClose.length === 0) {
    return event;
  }

  $tw.wiki.addTiddler(
    new $tw.Tiddler({ title: STORY_TIDDLER_TITLE }, storyTiddler, {
      list: tiddlers.slice(0, currentTiddlerIndex + 1),
    })
  );

  return event;
}

function toggleTiddlerMaximized(tiddlerTitle) {
  if ($tw.wiki.getTiddlerText(MAXIMIZED_TIDDLER_TITLE) === tiddlerTitle) {
    restoreTiddlerMaximized();
  } else if (tiddlerTitle) {
    $tw.wiki.setText(MAXIMIZED_TIDDLER_TITLE, "text", null, tiddlerTitle);
  }
}

function restoreTiddlerMaximized() {
  if ($tw.wiki.tiddlerExists(MAXIMIZED_TIDDLER_TITLE)) {
    $tw.wiki.deleteTiddler(MAXIMIZED_TIDDLER_TITLE);
  }
}

// ---

function oncePerFrame(callback) {
  let scheduled = false;

  return function () {
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        callback();
      });
    }
  };
}
