/*\
title: $:/plugins/rmnvsl/krystal/compatibility.js
type: application/javascript
module-type: startup

Turns the plugin off on a TiddlyWiki older than it requires. TiddlyWiki imports such a plugin without
a warning, and the Krystal layout would render a blank page there.

The tiddlers of the plugin are taken out of the wiki only in memory, before the page is rendered: the
standard layout is used and shows a message. Nothing is saved, so updating TiddlyWiki turns the
plugin back on, and going back to the previous version of the plugin finds the wiki as it was.

\*/

"use strict";

const { MIN_CORE_VERSION, isCoreSupported } = require("$:/plugins/rmnvsl/krystal/utils.js");

const PLUGIN_TITLE = "$:/plugins/rmnvsl/krystal";

exports.name = "krystal-compatibility";
exports.platforms = ["browser"];
exports.after = ["startup"];
exports.before = ["story"];
exports.synchronous = true;

exports.startup = function () {
  if (isCoreSupported()) {
    return;
  }

  $tw.wiki.unregisterPluginTiddlers(null, [PLUGIN_TITLE]);
  $tw.wiki.unpackPluginTiddlers();

  const plugin = $tw.wiki.getTiddler(PLUGIN_TITLE);
  const version = plugin && plugin.fields.version ? ` ${plugin.fields.version}` : "";

  new $tw.utils.Logger("Krystal").alert(
    `Krystal${version} requires ~TiddlyWiki ${MIN_CORE_VERSION} or newer, this wiki runs on ${$tw.version}. The plugin is turned off until you update ~TiddlyWiki or go back to the previous version of Krystal, see [[Update|https://crazko.github.io/krystal/#Update]].`
  );
};
