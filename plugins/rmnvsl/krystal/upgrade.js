/*\
title: $:/plugins/rmnvsl/krystal/upgrade.js
type: application/javascript
module-type: startup

UPGRADE ONLY - delete this file in the next minor version (0.7.0), then describe in Update
(main/tiddlers/Update.tid) how to do the cleanup below manually when updating from 0.5.x.

Cleans up after Krystal 0.5.x and older, which overrode core tiddlers instead of being a page
layout. Overrides the user never touched disappeared together with the old plugin, but copies
modified by the user stay in the wiki and break the layout:

* header templates tagged $:/tags/PageTemplate - header rendered twice and in other layouts
* core sidebar segments tagged as header items - items rendered twice in the header
* header items placed by list-before/list-after next to core sidebar segments - misplaced
* the backlinks template - its checkbox in settings toggled the tag of the template itself

Customizations of the user are kept. Runs on every startup, but does nothing in a wiki without
these leftovers. Anyone updating from 0.5.x straight to a later version can follow the manual
steps in the Update tiddler of the documentation.

\*/

"use strict";

exports.name = "krystal-upgrade";
exports.platforms = ["browser"];
// After the saver and the syncer are set up so the changes get saved, before the page is rendered
exports.after = ["startup"];
exports.before = ["story"];
exports.synchronous = true;

const { isCoreSupported } = require("$:/plugins/rmnvsl/krystal/utils.js");

const PLUGIN_TITLE = "$:/plugins/rmnvsl/krystal";
const HEADER_TAGS = [`${PLUGIN_TITLE}/header`, `${PLUGIN_TITLE}/header-small`];
const PAGE_TEMPLATE_TAG = "$:/tags/PageTemplate";
const VIEW_TEMPLATE_TAG = "$:/tags/ViewTemplate";
const CORE_SEGMENT_PREFIX = "$:/core/ui/SideBarSegments/";
const OLD_REFERENCES_TITLE = `${PLUGIN_TITLE}/references`;
const REFERENCES_BACKUP_TITLE = `${PLUGIN_TITLE}/references-backup`;
const REFERENCES_CONFIG_TITLE = `${PLUGIN_TITLE}/config/references`;

// Texts shipped by the old versions (hashed without whitespace), anything else is a customization:
// backlinks template (4 versions), core segments site-title, site-subtitle, page-controls and search
const OLD_TEXT_HASHES = new Set([
  1161468867, -1051143741, -613640211, -70280089, -1670934924, 1879583918, 1364420743, -193617477,
]);

// Fields of the header tags that do not carry any customization
const HEADER_PLAIN_FIELDS = new Set([
  "title", "text", "type", "tags", "list", "list-before", "created", "modified", "creator",
  "modifier", "revision", "bag",
]);

const normalize = (text) => (text || "").replace(/\s+/g, "");
const removeTags = (tiddler, tags) => {
  const remaining = (tiddler.fields.tags || []).filter((tag) => !tags.includes(tag));

  return remaining.length > 0 ? remaining : undefined;
};

exports.startup = function () {
  // Turned off by compatibility.js, the cleanup runs once TiddlyWiki is updated
  if (!isCoreSupported()) {
    return;
  }

  const wiki = $tw.wiki;
  const changes = [];

  // Not modified by the user - text of an old version of the plugin or of the core
  const isUnmodified = (tiddler) => {
    const text = normalize(tiddler.fields.text);
    const coreTiddler = wiki.getSubTiddler("$:/core", tiddler.fields.title);

    return (
      OLD_TEXT_HASHES.has($tw.utils.hashString(text)) ||
      (!!coreTiddler && normalize(coreTiddler.fields.text) === text)
    );
  };

  // Header item that replaces the core sidebar segment of the same name
  const getHeaderItem = (title) => {
    if (!title || !title.startsWith(CORE_SEGMENT_PREFIX)) {
      return null;
    }

    const item = `${PLUGIN_TITLE}/${title.slice(CORE_SEGMENT_PREFIX.length)}`;

    return wiki.isShadowTiddler(item) ? item : null;
  };

  const getCoreSegment = (item) =>
    item.startsWith(`${PLUGIN_TITLE}/`)
      ? CORE_SEGMENT_PREFIX + item.slice(PLUGIN_TITLE.length + 1)
      : null;

  // 1. Header - the order is computed from the current state before anything changes

  // Copies of core segments tagged as header items -> header items replacing them
  const oldSegments = new Map();
  const headerLists = new Map();

  HEADER_TAGS.forEach((tag) => {
    const header = wiki.getTiddler(tag);
    const isOldHeader = wiki.tiddlerExists(tag) && header.hasTag(PAGE_TEMPLATE_TAG);
    const items = wiki.filterTiddlers(`[all[shadows+tiddlers]tag[${tag}]!has[draft.of]]`);
    const segments = items.filter((title) => getHeaderItem(title) && wiki.tiddlerExists(title));

    if (!isOldHeader && segments.length === 0) {
      return;
    }

    segments.forEach((title) => oldSegments.set(title, getHeaderItem(title)));

    // Rebuild the header as the user saw it - the old plugin tagged core segments as header items
    // and the header listed them - and sort the items by the list, list-before and list-after
    // fields of the user in a scratch wiki. Then replace the segments with the new items.
    // The old lists named all segments, only those with a new item in this header count.
    const headerList = header.fields.list || [];
    const oldItems = new Set([
      ...headerList.filter((title) => items.includes(getHeaderItem(title))),
      ...segments,
    ]);
    const toOldItem = (title) =>
      oldItems.has(getCoreSegment(title)) ? getCoreSegment(title) : title;
    const visibleItems = [...new Set([...items.map(toOldItem), ...oldItems])];

    const sorter = new $tw.Wiki();
    visibleItems
      .map((title) => wiki.getTiddler(title))
      .forEach((tiddler) => tiddler && sorter.addTiddler(tiddler));
    sorter.addTiddler(new $tw.Tiddler({ title: tag, list: headerList.map(toOldItem) }));

    const order = sorter
      .sortByList(visibleItems, tag)
      .map((title) => getHeaderItem(title) || title);

    headerLists.set(tag, [...new Set(order)]);
  });

  oldSegments.forEach((item, title) => {
    const segment = wiki.getTiddler(title);

    if (isUnmodified(segment)) {
      wiki.deleteTiddler(title);
      changes.push(`removed the copy of \`${title}\`, the header shows \`${item}\` instead`);
    } else {
      // The new header item transcludes the segment, so the customization stays in the header
      wiki.addTiddler(new $tw.Tiddler(segment, { tags: removeTags(segment, HEADER_TAGS) }));
      changes.push(
        `removed the header tags from your customized \`${title}\`, the header shows it through \`${item}\``
      );
    }
  });

  headerLists.forEach((list, tag) => {
    const defaultHeader = wiki.getSubTiddler(PLUGIN_TITLE, tag);
    const userHeader = wiki.tiddlerExists(tag) ? wiki.getTiddler(tag) : null;
    const tags = userHeader ? removeTags(userHeader, [PAGE_TEMPLATE_TAG]) : undefined;
    const isCustomized =
      $tw.utils.stringifyList(list) !== $tw.utils.stringifyList(defaultHeader.fields.list || []) ||
      !!tags ||
      (!!userHeader && Object.keys(userHeader.fields).some((field) => !HEADER_PLAIN_FIELDS.has(field)));

    if (isCustomized) {
      // The header markup is part of the layout now, the header is only a tag of its items
      wiki.addTiddler(
        new $tw.Tiddler(
          userHeader || defaultHeader,
          { list, tags, text: undefined, "list-before": undefined },
          wiki.getModificationFields()
        )
      );
      changes.push(`updated \`${tag}\`, it is not a page template anymore and keeps your order of the items`);
    } else if (userHeader) {
      wiki.deleteTiddler(tag);
      changes.push(`removed the copy of \`${tag}\`, it is not a page template anymore`);
    }
  });

  // 2. Header items placed next to core segments, which are not in the header anymore

  const placedItems = new Set(
    HEADER_TAGS.flatMap((tag) => wiki.filterTiddlers(`[tag[${tag}]!has[draft.of]]`))
  );

  placedItems.forEach((title) => {
    const tiddler = wiki.getTiddler(title);
    const fields = {};

    ["list-before", "list-after"].forEach((field) => {
      const item = getHeaderItem(tiddler.fields[field]);

      if (item) {
        fields[field] = item;
        changes.push(`updated \`${title}\`, its \`${field}\` points to \`${item}\``);
      }
    });

    if (Object.keys(fields).length > 0) {
      wiki.addTiddler(new $tw.Tiddler(tiddler, fields, wiki.getModificationFields()));
    }
  });

  // 3. Backlinks

  if (wiki.tiddlerExists(OLD_REFERENCES_TITLE)) {
    const references = wiki.getTiddler(OLD_REFERENCES_TITLE);

    if (!references.hasTag(VIEW_TEMPLATE_TAG)) {
      wiki.setText(REFERENCES_CONFIG_TITLE, "text", null, "disable");
    }

    if (!isUnmodified(references)) {
      wiki.addTiddler(
        new $tw.Tiddler(references, {
          title: REFERENCES_BACKUP_TITLE,
          tags: removeTags(references, [VIEW_TEMPLATE_TAG]),
        })
      );
      changes.push(
        `moved your customized \`${OLD_REFERENCES_TITLE}\` to \`${REFERENCES_BACKUP_TITLE}\`, it is not used anymore`
      );
    }

    wiki.deleteTiddler(OLD_REFERENCES_TITLE);
    changes.push(
      `removed \`${OLD_REFERENCES_TITLE}\`, backlinks are turned on and off in the [[plugin settings|${PLUGIN_TITLE}/settings]]`
    );
  }

  if (changes.length > 0) {
    new $tw.utils.Logger("Krystal").alert(
      `Krystal is a page layout now and cleaned up tiddlers left over from its previous version:\n\n${changes
        .map((change) => `* ${change}`)
        .join("\n")}\n\nSee the [[changelog|${PLUGIN_TITLE}/changelog]] for more details.`
    );
  }
};
