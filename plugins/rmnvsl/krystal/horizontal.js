/*\
title: $:/plugins/rmnvsl/krystal/horizontal.js
type: application/javascript
module-type: storyview

Views the story as a horizontal sequence of tiddlers, used by the Krystal layout

\*/

"use strict";

const ClassicStoryView = require("$:/core/modules/storyviews/classic.js").classic;
const {
  ANIMATED_TIDDLER_CLASS,
  REMOVING_TIDDLER_CLASS,
  RIVER_CHANGE_EVENT,
  focusTiddler,
  isHorizontal,
  scrollRiverTo,
  updateStackPositions,
  whenAnimationsFinish,
} = require("$:/plugins/rmnvsl/krystal/utils.js");

// Start and end state of tiddlers being opened or closed, see river.css
const HIDDEN_TIDDLER_CLASS = "krystal-tiddler__frame--hidden";

/*
Keeps the focus when it is in a tiddler being closed. Moves it to the next tiddler, or the previous
one when the closed tiddler is the last, so keyboard users carry on from there and not from the
start of the page.
*/
function moveFocusFromTiddler(targetElement) {
  if (!targetElement.contains(document.activeElement)) {
    return;
  }

  const isOpenTiddler = (element) =>
    element.classList.contains("tc-tiddler-frame") &&
    !element.classList.contains(REMOVING_TIDDLER_CLASS);
  const findTiddler = (direction) => {
    let sibling = targetElement[direction];

    while (sibling && !isOpenTiddler(sibling)) {
      sibling = sibling[direction];
    }

    return sibling;
  };
  const neighbour = findTiddler("nextElementSibling") || findTiddler("previousElementSibling");

  if (neighbour) {
    focusTiddler(neighbour);
  } else {
    document.activeElement.blur();
  }
}

/*
Moves the focus to the tiddler navigated to, so keyboard users continue from it. Not when the focus
is in the tiddler already (e.g. in the editor of a new tiddler) or in a text field (e.g. the search),
not to take it from someone typing.
*/
function focusNavigatedTiddler(targetElement) {
  const activeElement = document.activeElement;
  const isTyping =
    !!activeElement &&
    (activeElement.isContentEditable || activeElement.matches("input, textarea, select"));

  if (targetElement.contains(activeElement) || isTyping) {
    return;
  }

  focusTiddler(targetElement);
}

function notifyRiverChange(river) {
  if (river) {
    river.dispatchEvent(new CustomEvent(RIVER_CHANGE_EVENT, { bubbles: true }));
  }
}

function isElement(node) {
  return !!node && node.nodeType === Node.ELEMENT_NODE;
}

const HorizontalStoryView = function (listWidget) {
  // The story view can be chosen for other layouts too (Control Panel > Appearance > Story View),
  // only the Krystal river is laid out horizontally, elsewhere behave as the classic story view
  const river = listWidget.parentDomNode;

  if (!river || !river.classList || !river.classList.contains("krystal-river")) {
    return new ClassicStoryView(listWidget);
  }

  this.listWidget = listWidget;
};

HorizontalStoryView.prototype.navigateTo = function (historyInfo) {
  const listElementIndex = this.listWidget.findListItem(0, historyInfo.title);

  if (listElementIndex === undefined) {
    return;
  }

  const listItemWidget = this.listWidget.children[listElementIndex];
  const targetElement = listItemWidget.findFirstDomNode();

  // Abandon if the list entry isn't a DOM element (it might be a text node)
  if (!isElement(targetElement)) {
    return;
  }

  if (isHorizontal()) {
    // Position within the list widget, it does not contain tiddlers that are being removed
    scrollRiverTo(targetElement, listElementIndex);
  } else {
    // Tiddlers are stacked vertically on small screens, let the core page scroller handle it
    this.listWidget.dispatchEvent({ type: "tm-scroll", target: targetElement });
  }

  focusNavigatedTiddler(targetElement);
};

HorizontalStoryView.prototype.insert = function (widget) {
  const targetElement = widget.findFirstDomNode();

  if (isElement(targetElement) && targetElement.parentElement) {
    // The new tiddler and the ones after it are painted at their stacking offsets from the start
    updateStackPositions(targetElement.parentElement);
  }

  // Abandon if animations are turned off or the list entry isn't a DOM element (it might be a text node)
  if (!$tw.utils.getAnimationDuration() || !isElement(targetElement)) {
    return;
  }

  targetElement.style.setProperty("--krystal-animated-width", `${targetElement.offsetWidth}px`);

  // Start hidden without a transition, then transition to the visible state
  targetElement.classList.add(HIDDEN_TIDDLER_CLASS);
  $tw.utils.forceLayout(targetElement);
  targetElement.classList.add(ANIMATED_TIDDLER_CLASS);
  targetElement.classList.remove(HIDDEN_TIDDLER_CLASS);

  whenAnimationsFinish(targetElement).then(() => {
    targetElement.classList.remove(ANIMATED_TIDDLER_CLASS);
    targetElement.style.removeProperty("--krystal-animated-width");
    notifyRiverChange(targetElement.parentElement);
  });
};

HorizontalStoryView.prototype.remove = function (widget) {
  const targetElement = widget.findFirstDomNode();
  const river = isElement(targetElement) ? targetElement.parentElement : null;
  const removeElement = () => {
    widget.removeChildDomNodes();

    if (river) {
      // Already done when the tiddler started closing, unless animations are turned off
      updateStackPositions(river);
    }

    notifyRiverChange(river);
  };

  if (isElement(targetElement)) {
    moveFocusFromTiddler(targetElement);
  }

  // Abandon if animations are turned off or the list entry isn't a DOM element (it might be a text node)
  if (!$tw.utils.getAnimationDuration() || !isElement(targetElement)) {
    removeElement();
    return;
  }

  targetElement.style.setProperty("--krystal-animated-width", `${targetElement.offsetWidth}px`);

  // Transition from the visible to the hidden state, remove the tiddler once it is hidden
  targetElement.classList.add(REMOVING_TIDDLER_CLASS, ANIMATED_TIDDLER_CLASS);
  // The other tiddlers move to their new place in the stack meanwhile
  updateStackPositions(river);
  $tw.utils.forceLayout(targetElement);
  targetElement.classList.add(HIDDEN_TIDDLER_CLASS);

  whenAnimationsFinish(targetElement).then(removeElement);
};

exports.horizontal = HorizontalStoryView;
