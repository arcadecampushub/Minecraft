/* Builds the M6 mods (mods/m6-*.js) from src/m6/server/*.js and src/m6/wands/*.js.
 *   node src/m6/build-m6.js
 * Server mods reuse the shared M2 runtime (M2Common + M2Client) copied verbatim from mods/m2-fly.js; wand mods reuse the
 * whole content-pack runtime of mods/m1-magic.js (ArcadeCommon, textures, fixed ids, registration) and only swap the
 * wand list, actions, recipes and textures. Each source file starts with a JSON header comment:
 *   /*@mod {"id":"m6-rtp","name":"...","description":"...","kind":"commands","version":"1.0.0","icon":"R"} *\/
 */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "../.."), MODS = path.join(ROOT, "mods");
const fly = fs.readFileSync(path.join(MODS, "m2-fly.js"), "utf8");
const a = fly.indexOf("function M2Common() {"), b = fly.indexOf("  /*@@SERVER_BEGIN*/");
if (a < 0 || b < 0) throw new Error("M2 runtime markers not found in m2-fly.js");
const RUNTIME = fly.slice(a, b); // M2Common + M2Client
const LIB = fs.readFileSync(path.join(__dirname, "lib.js"), "utf8");
const magic = fs.readFileSync(path.join(MODS, "m1-magic.js"), "utf8");

function header(src, file) {
  const m = src.match(/\/\*@mod (\{[\s\S]*?\})\s*\*\//);
  if (!m) throw new Error("no @mod header in " + file);
  return JSON.parse(m[1]);
}
const out = [];

/* ---- server mods: the source file defines function Server() { ... } and may define clientPart() ---- */
for (const f of fs.readdirSync(path.join(__dirname, "server")).filter((x) => x.endsWith(".js")).sort()) {
  const src = fs.readFileSync(path.join(__dirname, "server", f), "utf8"), h = header(src, f);
  const help = JSON.stringify(h.help || null);
  const js = `/* ${h.id}: ${h.name} (Arcade Campus M6, ModAPI / EaglerForgeInjector 2.7.x, EaglercraftX 1.8.8 + Eaglercraft 1.12.2)
 * ${h.description}
 * Built by src/m6/build-m6.js from src/m6/server/${f} (edit that file, not this one). */
(function () {
  try {
    ModAPI.meta.title(${JSON.stringify(h.name)});
    ModAPI.meta.version(${JSON.stringify(h.version || "1.0.0")});
    ModAPI.meta.description(${JSON.stringify(h.short || h.description.slice(0, 120))});
    ModAPI.meta.credits("By Arcade Campus");
  } catch (e) { }

  // ---- M2 shared runtime (copied from mods/m2-fly.js) ----
${RUNTIME}
  /*@@SERVER_BEGIN*/
${src.replace(/\/\*@mod[\s\S]*?\*\/\s*/, "").replace("/*@M6LIB*/", () => LIB)}
  /*@@SERVER_END*/

  M2Client(${JSON.stringify(h.id)}, ${JSON.stringify(h.name)}, null, true);
  try { if (typeof clientPart === "function") clientPart(); } catch (e) { console.error("[${h.id}] client part failed", e); }
  try { ModAPI.dedicatedServer.appendCode(M2Common); ModAPI.dedicatedServer.appendCode(Server); } catch (e) { console.error("[${h.id}] install failed", e); }
})();
`;
  fs.writeFileSync(path.join(MODS, h.id + ".js"), js);
  out.push(h);
}

/* ---- wand mods: the source file defines WANDS (list), ACTIONS (object literal source), RECIPES (function source) ---- */
for (const f of fs.readdirSync(path.join(__dirname, "wands")).filter((x) => x.endsWith(".js")).sort()) {
  const src = fs.readFileSync(path.join(__dirname, "wands", f), "utf8"), h = header(src, f);
  const def = {}; // evaluated pieces
  const pieces = {};
  for (const k of ["HELPERS", "ACTIONS", "RECIPES"]) {
    const m = src.match(new RegExp("//@" + k + "\\n([\\s\\S]*?)//@END"));
    pieces[k] = m ? m[1] : "";
  }
  const wands = JSON.parse(src.match(/\/\*@wands (\[[\s\S]*?\])\s*\*\//)[1]); // [[id, name, tab, palette{c,l,d}]]
  let js = magic;
  const rep = (from, to, all) => { if (js.indexOf(from) < 0) throw new Error(f + ": template text not found: " + from.slice(0, 80)); js = all ? js.split(from).join(to) : js.replace(from, () => to); };
  rep(js.slice(0, js.indexOf("(function M1MagicMod() {")), `/* ${h.id}: ${h.name} (Arcade Campus M6). ${h.description}
 * Built by src/m6/build-m6.js from src/m6/wands/${f} on top of the m1-magic runtime (edit the source, not this file). */
`);
  rep("(function M1MagicMod() {", "(function M6WandMod() {");
  rep('ModAPI.meta.title("M1 Magic");', "ModAPI.meta.title(" + JSON.stringify(h.name) + ");");
  rep('ModAPI.meta.version("1.1.0");', "ModAPI.meta.version(" + JSON.stringify(h.version || "1.0.0") + ");");
  rep('ModAPI.meta.description("Fireball, Lightning, Teleport wands and a Healing Staff (cooldowns).");', "ModAPI.meta.description(" + JSON.stringify(h.short || h.name) + ");");
  // fixed ids of the new items: merged into the shared table (which may come from an older mod that does not know them)
  const ids = {}; wands.forEach((w) => { ids[w[0]] = { mod: h.id, id: w[4] }; });
  const idLineEnd = js.indexOf("\n", js.indexOf("var IDS = G.__arcadeIdTable"));
  js = js.slice(0, idLineEnd + 1) + `    (function (X) { for (var k in X) if (!IDS.items[k]) IDS.items[k] = X[k]; })(${JSON.stringify(ids)});\n` + js.slice(idLineEnd + 1);
  // actions
  const aStart = js.indexOf("    var ACTIONS = {"), aEnd = js.indexOf("    function register() {");
  js = js.slice(0, aStart) + pieces.HELPERS + "    var ACTIONS = {\n" + pieces.ACTIONS + "    };\n" + js.slice(aEnd);
  // tab per wand, names
  rep('plainItem(id, (id === "fireball_wand" || id === "lightning_wand") ? TABS.tabCombat : TABS.tabTools, over, true);',
    "plainItem(id, TABS[" + JSON.stringify(Object.fromEntries(wands.map((w) => [w[0], w[2]]))) + "[id] || \"tabTools\"], over, true);");
  const nm = wands.map((w) => `NAMES["item.${w[0]}.name"] = ${JSON.stringify(w[1])};`).join(" ");
  rep(`      NAMES["item.fireball_wand.name"] = "Fireball Wand"; NAMES["item.lightning_wand.name"] = "Lightning Wand";
      NAMES["item.teleport_wand.name"] = "Teleport Wand"; NAMES["item.healing_staff.name"] = "Healing Staff";`, "      " + nm);
  rep('console.log("[m1-magic] registered wands");', `console.log("[${h.id}] registered wands");`);
  const rStart = js.indexOf("      if (A.fireball_wand) t(\"fireball\""), rEnd = js.indexOf("      console.log(\"[m1-magic] registered \" + n + \" recipes\");");
  js = js.slice(0, rStart) + pieces.RECIPES + `      console.log("[${h.id}] registered " + n + " recipes");` + js.slice(rEnd + "      console.log(\"[m1-magic] registered \" + n + \" recipes\");".length);
  rep('defineMod("m1-magic", [], function () { register(); recipes(); });', `defineMod(${JSON.stringify(h.id)}, [], function () { register(); recipes(); });`);
  rep("function M1MagicRegister(isServer) {", "function M6WandRegister(isServer) {");
  rep('try { ModAPI.dedicatedServer.appendCode(M1MagicRegister); M1MagicRegister(); } catch (e) { console.error("[m1-magic] registration failed", e); return; }',
    `try { ModAPI.dedicatedServer.appendCode(M6WandRegister); M6WandRegister(); } catch (e) { console.error("[${h.id}] registration failed", e); return; }`);
  const wStart = js.indexOf("  var WANDS = ["), wEnd = js.indexOf("  var E = WANDS.map(");
  js = js.slice(0, wStart) + "  var WANDS = " + JSON.stringify(wands.map((w) => [w[0], w[1], w[3]])) + ";\n" + js.slice(wEnd);
  rep('ModAPI.meta.icon(ArcadeCommon.tex("m1-magic/icon", function (px, r) { TX.wand(px, r, WANDS[2][2]); }));', `ModAPI.meta.icon(ArcadeCommon.tex("${h.id}/icon", function (px, r) { TX.wand(px, r, WANDS[0][2]); }));`);
  rep('TX.listen("m1-magic", WANDS', `TX.listen("${h.id}", WANDS`);
  rep('await TX.stage("m1-magic", E);', `await TX.stage("${h.id}", E);`);
  // error labels
  js = js.split('"[m1-magic] " + id + " failed"').join(`"[${h.id}] " + id + " failed"`);
  if (/m1-magic|M1Magic/.test(js.replace(/m1-magic runtime/g, ""))) console.warn(f + ": still mentions m1-magic:", (js.match(/.{40}m1-magic.{40}/g) || []).slice(0, 5));
  fs.writeFileSync(path.join(MODS, h.id + ".js"), js);
  out.push(h);
}

/* ---- manifest ---- */
const mp = path.join(MODS, "mods.json"), man = JSON.parse(fs.readFileSync(mp, "utf8"));
for (const h of out) {
  const e = { id: h.id, name: h.name, description: h.description, version: h.version || "1.0.0", kind: h.kind || "qol", file: "mods/" + h.id + ".js",
    needs: h.needs || [], icon: h.icon || h.name.charAt(0), affectsWorld: !!h.affectsWorld, author: "Arcade Campus", versions: ["1.8.8", "1.12.2"] };
  const i = man.mods.findIndex((m) => m.id === h.id);
  if (i >= 0) man.mods[i] = e; else man.mods.push(e);
}
fs.writeFileSync(mp, JSON.stringify(man, null, 1));
console.log("built " + out.length + " mods: " + out.map((h) => h.id).join(", "));
