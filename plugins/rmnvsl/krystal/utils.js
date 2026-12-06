/*\
title: $:/plugins/rmnvsl/krystal/utils.js
type: application/javascript
module-type: library

Shared by the startup module (plugin.js) and the story view (horizontal.js)

\*/

"use strict";

const BREAKPOINT_TITLE = "$:/plugins/rmnvsl/krystal/config/breakpoint";
const DEFAULT_BREAKPOINT = 960;

// The core-version of plugin.info, TiddlyWiki imports plugins requiring a newer core without a warning
exports.MIN_CORE_VERSION = "5.3.0";

/** Whether this TiddlyWiki is new enough for the plugin, see compatibility.js. */
exports.isCoreSupported = function () {
  return $tw.utils.checkVersions($tw.version, exports.MIN_CORE_VERSION);
};

/** Class of tiddlers being opened or closed, until their animation ends. See river.css. */
exports.ANIMATED_TIDDLER_CLASS = "krystal-tiddler__frame--animated";

/** Class of tiddlers being closed, they stay in the river until their animation ends. */
exports.REMOVING_TIDDLER_CLASS = "krystal-tiddler__frame--removing";

/** Whether a tiddler is being opened, it is not at its place in the river until its animation ends. */
exports.isOpening = function (frame) {
  return (
    frame.classList.contains(exports.ANIMATED_TIDDLER_CLASS) &&
    !frame.classList.contains(exports.REMOVING_TIDDLER_CLASS)
  );
};

/** Whether tiddlers of the river are being opened or closed. */
exports.isRiverAnimating = function (river) {
  return !!river.querySelector(`:scope > .${exports.ANIMATED_TIDDLER_CLASS}`);
};

/**
 * Sets the position of every tiddler in the river and their count, the river stacks tiddlers at its
 * edges and reserves its width by them, see river.css. Set right when a tiddler is opened or starts
 * closing, the other tiddlers then move to their new place while it animates. Tiddlers being closed
 * are left out, they keep the position they had.
 *
 * Returns the tiddlers staying in the river.
 */
exports.updateStackPositions = function (river) {
  const tiddlers = Array.from(
    river.querySelectorAll(`:scope > .tc-tiddler-frame:not(.${exports.REMOVING_TIDDLER_CLASS})`)
  );

  setStyleProperty(river, "--krystal-count", tiddlers.length);
  tiddlers.forEach((tiddler, index) => setStyleProperty(tiddler, "--krystal-index", index));

  return tiddlers;
};

function setStyleProperty(element, property, value) {
  if (element.style.getPropertyValue(property) !== String(value)) {
    element.style.setProperty(property, value);
  }
}

/**
 * Whether the river is horizontal. From the breakpoint up tiddlers are laid out next to each
 * other and stacked at the edges of the river, below it they are laid out below each other.
 */
exports.isHorizontal = function () {
  // Read as the stylesheets read it, see $:/plugins/rmnvsl/krystal/templates/breakpoint
  const breakpoint = $tw.utils.parseNumber($tw.wiki.getTiddlerText(BREAKPOINT_TITLE, ""));

  return window.matchMedia(`(min-width: ${breakpoint > 0 ? breakpoint : DEFAULT_BREAKPOINT}px)`)
    .matches;
};

/** Whether the user prefers reduced motion. */
exports.prefersReducedMotion = function () {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
};

/** Event dispatched on the river when tiddlers have been opened or closed, after their animation. */
exports.RIVER_CHANGE_EVENT = "krystal-river-change";

/**
 * Resolves once all animations of the element have finished. Right away when there are none
 * (e.g. animations turned off), after a failsafe timeout when they never finish.
 */
exports.whenAnimationsFinish = function (element) {
  const animations = element.getAnimations();

  if (animations.length === 0) {
    return Promise.resolve();
  }

  return Promise.race([
    Promise.allSettled(animations.map((animation) => animation.finished)),
    new Promise((resolve) => setTimeout(resolve, $tw.utils.getAnimationDuration() + 1000)),
  ]);
};

/**
 * Moves the focus to the tiddler, the tiddler itself and not a control in it. It becomes focusable
 * only programmatically (tabindex -1). Does not scroll, the river is scrolled by its own logic.
 */
exports.focusTiddler = function (tiddlerElement) {
  if (!tiddlerElement.hasAttribute("tabindex")) {
    tiddlerElement.tabIndex = -1;
  }

  tiddlerElement.focus({ preventScroll: true });
};

/**
 * Scrolls the river so the tiddler at the given position of the story is centered.
 *
 * The tiddler might still be animating in (it starts with a negative margin), so the river might
 * not be wide enough yet and the browser would clamp the scroll position. In that case it scrolls
 * again once the animation is over.
 */
exports.scrollRiverTo = function (targetElement, tiddlerPosition) {
  const storyRiver = targetElement.parentElement;

  if (!storyRiver) {
    return;
  }

  // Reserve the width for all tiddlers in the river, including the one being opened, see
  // `.tc-story-river::before`
  const tiddlersCount = exports.updateStackPositions(storyRiver).length;

  const getTargetPosition = () => {
    const tiddlerWidth = targetElement.offsetWidth;
    const position = storyRiver.clientWidth / 2 - tiddlerWidth / 2;
    // Not past the end of the river once tiddlers being opened or closed are in place, it would
    // scroll there and back (e.g. following a link closes the tiddlers to the right)
    const maxPosition = Math.max(tiddlersCount * tiddlerWidth - storyRiver.clientWidth, 0);

    return Math.min(Math.max(tiddlerPosition * tiddlerWidth - position, 0), maxPosition);
  };

  const getMaxPosition = () => storyRiver.scrollWidth - storyRiver.clientWidth;

  const targetPosition = getTargetPosition();

  const behavior = exports.prefersReducedMotion() ? "auto" : "smooth";

  storyRiver.scroll({ left: targetPosition, behavior });

  if (targetPosition > getMaxPosition()) {
    exports.whenAnimationsFinish(targetElement).then(() => {
      if (targetElement.isConnected) {
        storyRiver.scroll({ left: getTargetPosition(), behavior });
      }
    });
  }
};
