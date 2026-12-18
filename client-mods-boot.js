/* Arcade Campus Hub: client-mods-boot.js  (early-boot WebGL hooks for client mods)
 * Load in <head> BEFORE the game script (and before client-mods.js):
 *     <script src="../client-mods-boot.js"></script>
 * Works on every Eaglercraft build (1.8.8 modded, stock 1.12.2 WASM-GC, 26.1.2...) because it only touches
 * the page's WebGL API, not the game. It patches the WebGL(2)RenderingContext PROTOTYPES (so contexts that
 * already exist are covered too, as long as the game does not cache the method references).
 *
 *  window.__achGL = {
 *     fullbright: 0..1   lift floor for the 16x16 dynamic lightmap texture (0 = off, 1 = pure white lightmap)
 *     zoom: >= 1         projection zoom (client-mods.js "zoom"); setting it installs / removes its hook
 *     setFullbright(v)   change the level and re-upload the last lightmap at once
 *     stats: {...}       diagnostics (lightmap uploads seen, texture ids)
 *  }
 *  Lightmap detection: a texture that was allocated 16x16 (texImage2D level 0, 16x16) and is then re-uploaded
 *  (texSubImage2D/texImage2D with pixel data, RGBA/UNSIGNED_BYTE) at least twice. Static 16x16 textures (missing
 *  texture etc.) are uploaded once, atlas animations are sub-rects of a big texture, so they are never touched.
 *  The game's own buffer is never modified: a lifted COPY is handed to the driver.
 *
 *  Cost (FX): the hot per-draw calls are NOT wrapped any more. The old version wrapped bindTexture, activeTexture
 *  (thousands of calls per second, a WeakMap lookup each) and uniformMatrix4fv (every matrix upload, also when zoom was
 *  off). Now the bound texture is asked from WebGL (getParameter) only inside the rare texImage2D / texStorage2D calls
 *  and the 16x16 lightmap uploads, and the uniformMatrix4fv hook exists only while zoom is > 1.
 *  Never throws; if anything is missing it simply does nothing. */
(function () {
  "use strict";
  if (window.__achGL) return;
  var G = { fullbright: 0, stats: { lm16: 0, lifted: 0, textures: 0, installed: false, last: null, zoomHook: false }, version: 2 };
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
    var px = a[a.length - 1], k = m + "(" + [a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7]].join(",") + "," + (px && px.constructor ? px.constructor.name + ":" + px.byteLength : px) + ")";
    G.dbg[k] = (G.dbg[k] || 0) + 1;
  }
  var info = new WeakMap();   // texture -> {w,h,n}
  var GL_RGBA = 0x1908, GL_UBYTE = 0x1401, GL_TEX2D = 0x0DE1, GL_TEX0 = 0x84C0, GL_BINDING_2D = 0x8069, GL_ACTIVE = 0x84E0;
  var protos = [];
  function bound(gl) { try { return gl.getParameter(GL_BINDING_2D); } catch (e) { return null; } }
  var liftBuf = new Uint8Array(1024);
  function lift(px, level) {   // into a reused buffer: the driver copies the data during the call
    var n = px.byteLength | 0;
    if (n !== 1024) return null;
    var src = px instanceof Uint8Array ? px : new Uint8Array(px.buffer, px.byteOffset, n), out = liftBuf, f = Math.round(level * 255);
    for (var i = 0; i < n; i++) { var v = src[i]; out[i] = v < f ? f : v; }
    return out;
  }
  function isLM(w, h, fmt, type, px) {
    return w === 16 && h === 16 && fmt === GL_RGBA && type === GL_UBYTE && px && px.byteLength === 1024;
  }
  var LM = null;   // last lightmap upload: {gl, tex, unit, px (original copy)}
  function note(gl, tex, how, px) {
    var i = info.get(tex); if (!i) { i = { w: 0, h: 0, n: 0 }; info.set(tex, i); }
    i.n++; G.stats.lm16++; G.stats.last = how;
    try {
      if (!LM || LM.gl !== gl) LM = { gl: gl, tex: tex, unit: 0, px: new Uint8Array(1024) };
      LM.tex = tex; LM.unit = (gl.getParameter(GL_ACTIVE) | 0) - GL_TEX0; LM.px.set(new Uint8Array(px.buffer, px.byteOffset, 1024));
    } catch (e) {}
    return i;
  }
  /* change the level and immediately re-upload the last lightmap so the change shows even if the game would not re-upload */
  G.setFullbright = function (v) {
    v = Math.max(0, Math.min(1, +v || 0));
    if (v === G.fullbright) return;
    G.fullbright = v;
    try {
      if (!LM || !G.raws) return;
      var gl = LM.gl, raw = G.raws.get(window.WebGL2RenderingContext && gl instanceof WebGL2RenderingContext ? WebGL2RenderingContext.prototype : WebGLRenderingContext.prototype);
      var su = gl.getParameter(GL_ACTIVE), prev;
      gl.activeTexture(GL_TEX0 + LM.unit); prev = gl.getParameter(GL_BINDING_2D); gl.bindTexture(GL_TEX2D, LM.tex);
      var o = v > 0 ? lift(LM.px, v) : LM.px;
      raw.texSubImage2D.call(gl, GL_TEX2D, 0, 0, 0, 16, 16, GL_RGBA, GL_UBYTE, o);
      gl.bindTexture(GL_TEX2D, prev || null); gl.activeTexture(su);
    } catch (e) { G.stats.refreshError = String(e); }
  };

  /* zoom: the projection-matrix hook only exists while zoom > 1 */
  var zoom = 1, zoomTmp = new Float32Array(16);
  function zoomHook(on) {
    protos.forEach(function (pr) {
      var raw = G.raws.get(pr); if (!raw || !raw.uniformMatrix4fv) return;
      if (on && !raw.zoomW) {
        var oUM = raw.uniformMatrix4fv;
        raw.zoomW = function (loc, transpose, v) {
          try {
            if (zoom > 1.001 && !transpose && v && v.length === 16 && v[11] === -1 && v[15] === 0 && arguments.length === 3) {
              for (var i = 0; i < 16; i++) zoomTmp[i] = v[i];
              zoomTmp[0] *= zoom; zoomTmp[5] *= zoom; G.stats.zoomed = (G.stats.zoomed || 0) + 1;
              return oUM.call(this, loc, transpose, zoomTmp);
            }
          } catch (e) {}
          return oUM.apply(this, arguments);
        };
        pr.uniformMatrix4fv = raw.zoomW;
      } else if (!on && raw.zoomW) {
        if (pr.uniformMatrix4fv === raw.zoomW) { pr.uniformMatrix4fv = oUMof(raw); raw.zoomW = null; }   // else someone wrapped it after us: keep ours (it is a no-op at zoom 1)
      }
    });
    G.stats.zoomHook = on;
  }
  function oUMof(raw) { return raw.uniformMatrix4fv; }
  try {
    Object.defineProperty(G, "zoom", { enumerable: true, configurable: true,
      get: function () { return zoom; },
      set: function (v) { v = +v; zoom = v > 1 ? v : 1; try { if (G.raws) zoomHook(zoom > 1.001); } catch (e) {} } });
  } catch (e) { G.zoom = 1; }

  function patch(proto) {
    if (!proto || proto.__achPatched) return;
    proto.__achPatched = true; protos.push(proto);
    var oTI = proto.texImage2D, oTS = proto.texSubImage2D, oST = proto.texStorage2D;
    (G.raws || (G.raws = new Map())).set(proto, { activeTexture: proto.activeTexture, bindTexture: proto.bindTexture, texSubImage2D: oTS, uniformMatrix4fv: proto.uniformMatrix4fv, zoomW: null });
    if (oST) proto.texStorage2D = function (target, levels, ifmt, w, h) {
      try {
        if (target === GL_TEX2D) {
          var tex = bound(this);
          if (tex) { var i = info.get(tex); if (!i) { i = { w: 0, h: 0, n: 0 }; info.set(tex, i); G.stats.textures++; } i.w = w; i.h = h; i.n = 0; }
        }
      } catch (e) {}
      return oST.apply(this, arguments);
    };
    if (oTI) proto.texImage2D = function (target, level, ifmt, w, h, border, fmt, type, px) {
      if (target !== GL_TEX2D || level !== 0 || arguments.length < 9) return oTI.apply(this, arguments);
      try {
        if (DBG) dbg("texImage2D", arguments);
        var tex = bound(this);
        if (tex) {
          var i = info.get(tex); if (!i) { i = { w: 0, h: 0, n: 0 }; info.set(tex, i); G.stats.textures++; }
          i.w = w; i.h = h;
          if (isLM(w, h, fmt, type, px)) {
            var i2 = note(this, tex, "texImage2D", px);
            if (G.fullbright > 0 && i2.n >= 2) { var o = lift(px, G.fullbright); if (o) { G.stats.lifted++; return oTI.call(this, target, level, ifmt, w, h, border, fmt, type, o); } }
          }
        }
      } catch (e) {}
      return oTI.apply(this, arguments);
    };
    if (oTS) proto.texSubImage2D = function (target, level, x, y, w, h, fmt, type, px) {
      /* fast exit for everything that is not a full 16x16 RGBA upload (atlas animations, chunk/font updates...) */
      if (w !== 16 || h !== 16 || x !== 0 || y !== 0 || level !== 0 || target !== GL_TEX2D || arguments.length < 9) return oTS.apply(this, arguments);
      try {
        if (DBG) dbg("texSubImage2D", arguments);
        if (isLM(w, h, fmt, type, px)) {
          var tex = bound(this), i = tex && info.get(tex);
          if (tex && (!i || (i.w === 16 && i.h === 16) || (!i.w && !i.h))) {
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

  /* ---- FPS Boost (client mod "fpsboost") ------------------------------------------------------------------
   * Render scale: every Eaglercraft build sizes its canvas as clientWidth * window.devicePixelRatio, re-read every
   * frame (1.8.8 / 1.12.2: PlatformInput.update), so reporting a smaller devicePixelRatio makes the game draw fewer
   * pixels and the browser stretches the canvas back to full size. Mouse coordinates use the same ratio, so aiming
   * and clicking stay right. G.realDPR() / window.__achRealDPR() give the true value to our own UI.
   * GPU hint: new WebGL contexts ask for the fast GPU (dual-GPU laptops) and no MSAA. Only while the boost is on. */
  var dprDesc = null, scale = 1, boostOn = false;
  try {
    dprDesc = Object.getOwnPropertyDescriptor(window, "devicePixelRatio") ||
      (window.Window && Object.getOwnPropertyDescriptor(Window.prototype, "devicePixelRatio")) || null;
  } catch (e) {}
  function realDPR() {
    try { var v = dprDesc && dprDesc.get ? dprDesc.get.call(window) : (dprDesc ? dprDesc.value : 1); return v > 0 ? v : 1; } catch (e) { return 1; }
  }
  G.realDPR = window.__achRealDPR = realDPR;
  var dprHooked = false;
  function hookDpr() {
    if (dprHooked || !dprDesc) return;
    try {
      Object.defineProperty(window, "devicePixelRatio", { configurable: true, enumerable: true,
        get: function () { var r = realDPR(); return scale < 0.999 ? Math.max(0.1, r * scale) : r; },
        set: function () {} });
      dprHooked = true;
    } catch (e) { G.stats.dprError = String(e); }
  }
  var sharp = true;
  function lowresClass() { try { document.documentElement.classList.toggle("ach-lowres", sharp && scale < 0.999); } catch (e) {} }
  /* only the builds whose canvas size AND mouse mapping both re-read devicePixelRatio every frame (checked in their
     code): 1.8.8 and 1.12.2-fixed. 1.5.2 caches it at start, so a change there would put the mouse off target. */
  G.canScale = /\/(1\.8\.8|1\.12\.2-fixed)\//.test(location.pathname) || !!window.__achAllowScale;
  G.setRenderScale = function (v) {
    v = +v; v = isFinite(v) ? Math.max(0.25, Math.min(1, v)) : 1;
    if (!G.canScale) v = 1;
    scale = v; if (v < 0.999) hookDpr();
    G.stats.renderScale = scale;
    lowresClass();
  };
  G.setSharp = function (on) { sharp = !!on; lowresClass(); };
  G.getRenderScale = function () { return scale; };
  G.setBoost = function (on) { boostOn = !!on; };
  try {
    var st2 = JSON.parse(localStorage.getItem("achClient.v1") || "null"), fb2 = st2 && st2.mods && st2.mods.fpsboost;
    if (fb2 ? fb2.on : true) {
      fb2 = fb2 || {};
      boostOn = true;
      if (fb2.opt && fb2.opt.sharp === false) sharp = false;
      var sc = fb2.opt && typeof fb2.opt.scale === "number" ? fb2.opt.scale : 100;
      var lowEnd = false; try { lowEnd = /\bCrOS\b/.test(navigator.userAgent) || (navigator.deviceMemory > 0 && navigator.deviceMemory <= 4); } catch (e) {}
      var as = fb2.opt && typeof fb2.opt.autoScaleNow === "number" ? fb2.opt.autoScaleNow : (lowEnd ? 70 : 100);
      G.setRenderScale(Math.min(sc, (fb2.opt && fb2.opt.autoscale === false) ? 100 : as) / 100);
    }
  } catch (e) {}
  try {
    var css = document.createElement("style");   // keep the stretched canvas sharp-edged instead of blurry
    css.textContent = "html.ach-lowres canvas{image-rendering:pixelated;image-rendering:crisp-edges}";
    (document.head || document.documentElement).appendChild(css);
  } catch (e) {}
  try {
    var oGC = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, attrs) {
      if (boostOn && (type === "webgl" || type === "webgl2" || type === "experimental-webgl")) {
        try {
          var a = {}; if (attrs && typeof attrs === "object") for (var k in attrs) a[k] = attrs[k];
          if (!a.powerPreference || a.powerPreference === "default") a.powerPreference = "high-performance";
          a.antialias = false;
          G.stats.ctxHint = true;
          return oGC.call(this, type, a);
        } catch (e) {}
      }
      return oGC.apply(this, arguments);
    };
  } catch (e) {}
})();
