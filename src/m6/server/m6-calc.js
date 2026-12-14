/*@mod {"id":"m6-calc","name":"Calculator","kind":"commands","icon":"=","short":"/calc maths in chat","description":"/calc <expression> does maths in chat: + - * / % ^, brackets, sqrt, sin/cos/tan (degrees), round/floor/ceil, abs, min/max, pi. Handy helpers: /calc stacks <n> (items -> stacks of 64) and /calc nether <x> <z> (Overworld -> Nether coordinates)."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "calc";
  /*@M6LIB*/
  function parse(src) { // recursive descent, no eval
    var i = 0, s = src.replace(/\s+/g, "").toLowerCase();
    function peek() { return s.charAt(i); }
    function num() {
      var m = s.slice(i).match(/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/); if (!m) throw new Error("number expected at '" + s.slice(i, i + 6) + "'");
      i += m[0].length; return parseFloat(m[0]);
    }
    var F = { sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, log: Math.log10, ln: Math.log,
      sin: function (x) { return Math.sin(x * Math.PI / 180); }, cos: function (x) { return Math.cos(x * Math.PI / 180); }, tan: function (x) { return Math.tan(x * Math.PI / 180); },
      min: Math.min, max: Math.max };
    function atom() {
      var c = peek();
      if (c === "(") { i++; var v = expr(); if (peek() !== ")") throw new Error("missing )"); i++; return v; }
      if (c === "-") { i++; return -factor(); }
      if (c === "+") { i++; return factor(); }
      var m = s.slice(i).match(/^[a-z]+/);
      if (m) {
        i += m[0].length;
        if (m[0] === "pi") return Math.PI;
        if (m[0] === "e") return Math.E;
        var f = F[m[0]]; if (!f) throw new Error("unknown '" + m[0] + "'");
        if (peek() !== "(") throw new Error(m[0] + " needs (...)"); i++;
        var args = [expr()]; while (peek() === ",") { i++; args.push(expr()); }
        if (peek() !== ")") throw new Error("missing )"); i++;
        return f.apply(null, args);
      }
      return num();
    }
    function factor() { var b = atom(); if (peek() === "^") { i++; return Math.pow(b, factor()); } return b; }
    function term() { var v = factor(); for (;;) { var c = peek(); if (c === "*") { i++; v *= factor(); } else if (c === "/") { i++; v /= factor(); } else if (c === "%") { i++; v %= factor(); } else return v; } }
    function expr() { var v = term(); for (;;) { var c = peek(); if (c === "+") { i++; v += term(); } else if (c === "-") { i++; v -= term(); } else return v; } }
    var r = expr(); if (i < s.length) throw new Error("unexpected '" + s.charAt(i) + "'");
    return r;
  }
  function fmt(v) { if (!isFinite(v)) return String(v); return Math.abs(v) >= 1e12 || (Math.abs(v) < 1e-6 && v !== 0) ? v.toExponential(6) : String(Math.round(v * 1e8) / 1e8); }
  M2.addHelp(ID, "Calculator", [["/calc <expression>", "e.g. /calc (64*9)/3, sqrt(2), 2^10"], ["/calc stacks <n>", "items -> stacks"], ["/calc nether <x> <z>", "Overworld -> Nether coords"]]);
  M2.cmd(ID, ["calc", "math"], { player: false }, function (sender, a) {
    if (!a.length) return M2.usage(sender, "/calc <expression>");
    if (a[0] === "stacks") { var n = parseInt(a[1], 10); if (!(n >= 0)) return M2.usage(sender, "/calc stacks <items>"); return M2.reply(sender, n + " items = " + Math.floor(n / 64) + " stacks + " + (n % 64) + " (" + (n / 1728).toFixed(2) + " chests' worth of 27 slots)"); }
    if (a[0] === "nether") { var x = Number(a[1]), z = Number(a[2]); if (!isFinite(x) || !isFinite(z)) return M2.usage(sender, "/calc nether <x> <z>"); return M2.reply(sender, "Overworld " + x + ", " + z + " = Nether " + Math.floor(x / 8) + ", " + Math.floor(z / 8) + "  (Nether -> Overworld: " + x * 8 + ", " + z * 8 + ")"); }
    var e = a.join(" ");
    try { M2.reply(sender, e + " = §f" + fmt(parse(e))); } catch (err) { M2.reply(sender, "Can't calculate that: " + err.message, true); }
  });
  M2.log("calc installed");
}
