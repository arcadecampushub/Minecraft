/* Arcade Campus Hub: client-mods-boot.js  (early-boot WebGL hooks for client mods)
 * Load in <head> BEFORE the game script (and before client-mods.js):
 *     <script src="../client-mods-boot.js"></script>
 * Works on every Eaglercraft build (1.8.8 modded, stock 1.12.2 WASM-GC, 26.1.2...) because it only touches
 * the page's WebGL API, not the game. It patches the WebGL(2)RenderingContext PROTOTYPES (so contexts that
 * already exist are covered too, as long as the game does not cache the method references).
 *
 *  window.__achGL = {
 *     fullbright: 0..1   lift floor for the 16x16 dynamic lightmap texture (0 = off, 1 = pure white lightmap)
 *     nofog: bool        (best effort: rewrites fog uniforms? no - see client-mods.js; kept false here)
 *     stats: {...}       diagnostics (lightmap uploads seen, texture ids)
 *  }
 *  Lightmap detection: a texture that was allocated 16x16 (texImage2D level 0, 16x16) and is then re-uploaded
 *  (texSubImage2D/texImage2D with pixel data, RGBA/UNSIGNED_BYTE) at least twice. Static 16x16 textures (missing
 *  texture etc.) are uploaded once, atlas animations are sub-rects of a big texture, so they are never touched.
 *  The game's own buffer is never modified: a lifted COPY is handed to the driver.
 *  Never throws; if anything is missing it simply does nothing. */
(function () {
  "use strict";
  if (window.__achGL) return;
  var G = { fullbright: 0, zoom: 1, stats: { lm16: 0, lifted: 0, textures: 0, installed: false, last: null }, version: 1 };
  window.__achGL = G;
  try {
    var st = JSON.parse(localStorage.getItem("achClient.v1") || "null");
    var fb = st && st.mods && st.mods.fullbright;
    if (fb && fb.on && (fb.opt == null || fb.opt.method !== "modapi")) {
      var lv = fb.opt && typeof fb.opt.level === "number" ? fb.opt.level : 100;
      G.fullbright = Math.max(0, Math.min(1, lv / 100));
    }
  } catch (e) {}

  var DBG = false; try { DBG = localStorage.getItem("achClient.dbg") === "1"; } catch (e) {}
  G.dbg = {};
  function dbg(m, a) {
    if (!DBG) return;
    var px = a[a.length - 1], k = m + "(" + [a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7]].join(",") + "," + (px && px.constructor ? px.constructor.name + ":" + px.byteLength : px) + ")";
    G.dbg[k] = (G.dbg[k] || 0) + 1;
  }
  var info = new WeakMap();   // texture -> {w,h,n}
  var ctxs = new WeakMap();   // gl -> {unit, bound:{}}
  var GL_RGBA = 0x1908, GL_UBYTE = 0x1401, GL_TEX2D = 0x0DE1, GL_TEX0 = 0x84C0;
  function cs(gl) { var s = ctxs.get(gl); if (!s) { s = { unit: 0, bound: {} }; ctxs.set(gl, s); } return s; }
  function lift(px, level) {
    var n = px.byteLength | 0;
    if (!n) return null;
    var src = new Uint8Array(px.buffer, px.byteOffset, n), out = new Uint8Array(n), f = Math.round(level * 255);
    for (var i = 0; i < n; i++) { var v = src[i]; out[i] = v < f ? f : v; }
    return out;
  }
  function isLM(gl, tex, w, h, fmt, type, px) {
    return tex && w === 16 && h === 16 && fmt === GL_RGBA && type === GL_UBYTE && px && px.byteLength === 1024;
  }
  var LM = null;   // last lightmap upload: {gl, tex, unit, px (original copy)}
  function note(gl, tex, how, px) {
    var i = info.get(tex); if (!i) { i = { w: 0, h: 0, n: 0 }; info.set(tex, i); }
    i.n++; G.stats.lm16++; G.stats.last = how;
    try { if (!LM || LM.gl !== gl) LM = { gl: gl, tex: tex, unit: 0, px: new Uint8Array(1024) }; LM.tex = tex; LM.unit = cs(gl).unit; LM.px.set(new Uint8Array(px.buffer, px.byteOffset, 1024)); } catch (e) {}
    return i;
  }
  /* change the level and immediately re-upload the last lightmap so the change shows even if the game would not re-upload */
  G.setFullbright = function (v) {
    v = Math.max(0, Math.min(1, +v || 0));
    if (v === G.fullbright) return;
    G.fullbright = v;
    try {
      if (!LM || !G.raws) return;
      var gl = LM.gl, s = cs(gl), su = s.unit, prev = s.bound[LM.unit], raw = G.raws.get(window.WebGL2RenderingContext && gl instanceof WebGL2RenderingContext ? WebGL2RenderingContext.prototype : WebGLRenderingContext.prototype);
      raw.activeTexture.call(gl, GL_TEX0 + LM.unit); raw.bindTexture.call(gl, GL_TEX2D, LM.tex);
      var o = v > 0 ? lift(LM.px, v) : LM.px;
      raw.texSubImage2D.call(gl, GL_TEX2D, 0, 0, 0, 16, 16, GL_RGBA, GL_UBYTE, o);
      raw.bindTexture.call(gl, GL_TEX2D, prev || null); raw.activeTexture.call(gl, GL_TEX0 + su);
    } catch (e) { G.stats.refreshError = String(e); }
  };
  function patch(proto) {
    if (!proto || proto.__achPatched) return;
    proto.__achPatched = true;
    (G.raws || (G.raws = new Map())).set(proto, { activeTexture: proto.activeTexture, bindTexture: proto.bindTexture, texSubImage2D: proto.texSubImage2D });
    var oBind = proto.bindTexture, oAct = proto.activeTexture, oTI = proto.texImage2D, oTS = proto.texSubImage2D, oST = proto.texStorage2D;
    if (oBind) proto.bindTexture = function (t, tex) {
      if (t === GL_TEX2D) { var s = cs(this); s.bound[s.unit] = tex; }
      return oBind.apply(this, arguments);
    };
    if (oAct) proto.activeTexture = function (u) { cs(this).unit = u - GL_TEX0; return oAct.apply(this, arguments); };
    var oUM = proto.uniformMatrix4fv;
    if (oUM) proto.uniformMatrix4fv = function (loc, transpose, v, a, b) {
      try {
        if (DBG && v && v.length === 16) {
          var k = [v[0], v[5], v[10], v[11], v[14], v[15]].map(function (x) { return Math.round(x * 1000) / 1000; }).join(",");
          if (Object.keys(G.mats || (G.mats = {})).length < 60 || G.mats[k]) G.mats[k] = (G.mats[k] || 0) + 1;
        }
        if (G.zoom > 1.001 && !transpose && v && v.length === 16 && v[11] === -1 && v[15] === 0) {
          var o = new Float32Array(16); for (var i = 0; i < 16; i++) o[i] = v[i];
          o[0] *= G.zoom; o[5] *= G.zoom; G.stats.zoomed = (G.stats.zoomed || 0) + 1;
          return oUM.call(this, loc, transpose, o);
        }
      } catch (e) {}
      return oUM.apply(this, arguments);
    };
    if (oST) proto.texStorage2D = function (target, levels, ifmt, w, h) {
      try {
        if (target === GL_TEX2D) {
          var s = cs(this), tex = s.bound[s.unit];
          if (tex) { var i = info.get(tex); if (!i) { i = { w: 0, h: 0, n: 0 }; info.set(tex, i); G.stats.textures++; } i.w = w; i.h = h; i.n = 0; }
        }
      } catch (e) {}
      return oST.apply(this, arguments);
    };
    if (oTI) proto.texImage2D = function (target, level, ifmt, w, h, border, fmt, type, px) {
      try {
        dbg("texImage2D", arguments);
        if (arguments.length >= 9 && target === GL_TEX2D && level === 0) {
          var s = cs(this), tex = s.bound[s.unit];
          if (tex) {
            var i = info.get(tex); if (!i) { i = { w: 0, h: 0, n: 0 }; info.set(tex, i); G.stats.textures++; }
            i.w = w; i.h = h;
            if (isLM(this, tex, w, h, fmt, type, px)) {
              var i2 = note(this, tex, "texImage2D", px);
              if (G.fullbright > 0 && i2.n >= 2) { var o = lift(px, G.fullbright); if (o) { G.stats.lifted++; return oTI.call(this, target, level, ifmt, w, h, border, fmt, type, o); } }
            }
          }
        }
      } catch (e) {}
      return oTI.apply(this, arguments);
    };
    if (oTS) proto.texSubImage2D = function (target, level, x, y, w, h, fmt, type, px) {
      try {
        dbg("texSubImage2D", arguments);
        if (arguments.length >= 9 && target === GL_TEX2D && level === 0 && x === 0 && y === 0) {
          var s = cs(this), tex = s.bound[s.unit], i = tex && info.get(tex);
          if (tex && (!i || (i.w === 16 && i.h === 16) || (!i.w && !i.h)) && isLM(this, tex, w, h, fmt, type, px)) {
            var i2 = note(this, tex, "texSubImage2D", px);
            if (G.fullbright > 0 && i2.n >= 2) { var o = lift(px, G.fullbright); if (o) { G.stats.lifted++; return oTS.call(this, target, level, x, y, w, h, fmt, type, o); } }
          }
        }
      } catch (e) {}
      return oTS.apply(this, arguments);
    };
  }
  try {
    patch(window.WebGLRenderingContext && WebGLRenderingContext.prototype);
    patch(window.WebGL2RenderingContext && WebGL2RenderingContext.prototype);
    G.stats.installed = true;
  } catch (e) { G.stats.error = String(e); }
})();
