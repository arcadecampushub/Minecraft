/* Arcade Campus Hub: world-converter-worker.js - heavy work of the World Converter (chunk conversion, gzip, EPK/ZIP/MCA).
 * Messages in:  {op:"init", src, dst, useModBlocks, legacyMods, newName, keep, rawOut}
 *               {op:"files", id, files:[{path, data:ArrayBuffer}]}            -> {id, out:[{path, data}], n}   (keep: only level.dat
 *                                                                                is returned, the rest stays in the worker for "zip")
 *               {op:"report", id}                                          -> {id, report}
 *               {op:"zip", id, root, extra:[{name, data}]}                  -> {id, data}  vanilla Anvil .zip of the kept files
 *               {op:"readEpk"|"readZip", id, data}                         -> {id, world:{type, name, meta, files:[{path, data}]}}
 *               {op:"writeEpk", id, name, type, files}                     -> {id, data}
 * Every reply carries {ok:true} or {ok:false, error}. */
importScripts("world-converter-data.js", "world-converter-core.js");
var W = self.WorldsCore, conv = null, newName = "World", keep = null;

function ab(u8) { return u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8.buffer : u8.slice().buffer; }
function reply(id, o, transfer) { o.id = id; o.ok = true; self.postMessage(o, transfer || []); }

/* uploaded world (.zip): vanilla Java world (level.dat + region/*.mca, DIM-1, DIM1) or our own export (same layout plus
   arcade-world.json) -> files in the Eaglercraft layout. Eaglercraft-style zips (level0/<hex>.dat) are taken as they are. */
function fromZip(entries) {
  var ld = entries.filter(function (e) { return /(^|\/)level\.dat$/.test(e.name); }).sort(function (a, b) { return a.name.length - b.name.length; })[0];
  if (!ld) throw new Error("The ZIP has no level.dat (it is not a Minecraft world).");
  var root = ld.name.slice(0, ld.name.length - "level.dat".length);
  var files = [], jobs = [], meta = null, bad = 0;
  entries.forEach(function (e) {
    if (e.name.indexOf(root) !== 0) return;
    var rel = e.name.slice(root.length), m;
    if (rel === "level.dat") files.push({ path: "level.dat", data: e.data });
    else if (rel === "arcade-world.json") { try { meta = JSON.parse(new TextDecoder().decode(e.data)); } catch (x) {} }
    else if ((m = /^(?:(DIM-?\d+)\/)?region\/r\.(-?\d+)\.(-?\d+)\.mca$/.exec(rel))) {
      var dim = m[1] ? "level" + m[1].slice(3) : "level0";
      W.readMca(e.data, +m[2], +m[3]).forEach(function (c) {
        var p = c.comp === 2 ? W.inflate(c.data) : c.comp === 1 ? W.gunzip(c.data) : c.comp === 3 ? Promise.resolve(c.data.slice()) : Promise.reject(new Error("compression " + c.comp));
        jobs.push(p.then(function (raw) { files.push({ path: dim + "/" + W.chunkPath(c.cx, c.cz) + ".dat", data: raw }); }, function () { bad++; }));
      });
    } else if ((m = /^(level-?\d+)\/([0-9A-Fa-f]{12})\.dat$/.exec(rel))) files.push({ path: m[1] + "/" + m[2].toUpperCase() + ".dat", data: e.data });
    else if (/^region\/.*\.mcr$/.test(rel)) throw new Error("This world uses the old MCRegion format (Minecraft 1.1 or older); open it in a newer Minecraft first.");
    else if ((m = /^playerdata\/(.+\.dat)$/.exec(rel)) || (m = /^players\/(.+\.dat)$/.exec(rel)) || (m = /^player\/(.+\.dat)$/.exec(rel)))
      files.push({ path: (/^playerdata/.test(rel) ? "playerdata/" : "player/") + m[1], data: e.data });
    else if (/^data\/(map_\d+|idcounts)\.dat$/.test(rel)) files.push({ path: rel, data: e.data });
  });
  return Promise.all(jobs).then(function () { return { files: files, meta: meta, bad: bad }; });
}

self.onmessage = function (ev) {
  var m = ev.data, id = m.id;
  function fail(e) { self.postMessage({ id: id, ok: false, error: String(e && e.message || e) }); }
  try {
    if (m.op === "init") {
      conv = new W.Converter({ src: m.src, dst: m.dst, useModBlocks: m.useModBlocks, legacyMods: m.legacyMods });
      conv.rawOut = !!m.rawOut;
      newName = m.newName || "World";
      keep = m.keep ? [] : null;
      reply(id, {});
    } else if (m.op === "files") {
      var out = [], tr = [];
      var seq = Promise.resolve();
      m.files.forEach(function (f) {
        seq = seq.then(function () {
          return conv.file(f.path, new Uint8Array(f.data), newName).then(function (r) {
            if (!r) return;
            if (keep) { keep.push({ path: r.path, data: r.data }); if (r.path === "level.dat") out.push({ path: r.path, data: r.data.slice().buffer }); return; }
            var b = ab(r.data); out.push({ path: r.path, data: b }); tr.push(b);
          }, function (e) { conv.r.notes.push("could not convert " + f.path + ": " + (e && e.message)); if (/^level\.dat$/.test(f.path)) throw e; });
        });
      });
      seq.then(function () { reply(id, { out: out, n: m.files.length }, tr); }, fail);
    } else if (m.op === "report") {
      reply(id, { report: conv.report() });
    } else if (m.op === "zip") {
      var extra = (m.extra || []).map(function (e) { return { name: e.name, data: typeof e.data === "string" ? new TextEncoder().encode(e.data) : new Uint8Array(e.data) }; });
      W.anvilZip(keep || [], m.root || "World", extra).then(function (z) { keep = null; reply(id, { data: z.buffer }, [z.buffer]); }, fail);
    } else if (m.op === "readEpk") {
      W.readEpk(new Uint8Array(m.data)).then(function (w) {
        var tr = [];
        var files = w.files.map(function (f) { var b = ab(f.data); tr.push(b); return { path: f.name, data: b }; });
        reply(id, { world: { type: w.type, name: w.name, meta: null, files: files } }, tr);
      }, fail);
    } else if (m.op === "readZip") {
      W.readZip(new Uint8Array(m.data)).then(fromZip).then(function (z) {
        var tr = [];
        var files = z.files.map(function (f) { var b = ab(f.data); tr.push(b); return { path: f.path, data: b }; });
        reply(id, { world: { type: "zip", name: z.meta && z.meta.name || "", meta: z.meta, badChunks: z.bad, files: files } }, tr);
      }).catch(fail);
    } else if (m.op === "writeEpk") {
      var e = W.writeEpk(m.name, m.owner || "UNKNOWN", m.type, m.files.map(function (f) { return { name: f.path, data: new Uint8Array(f.data) }; }));
      reply(id, { data: e.buffer }, [e.buffer]);
    } else fail("unknown op " + m.op);
  } catch (e) { fail(e); }
};
