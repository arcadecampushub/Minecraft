/*@mod {"id":"m6-fun","name":"Party Games","kind":"commands","icon":"?","short":"/roll /flip /8ball /rps","description":"/roll [sides] rolls a dice, /flip flips a coin, /8ball <question> asks the magic 8-ball, /rps <rock|paper|scissors> plays against the server. Everyone online sees the result."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "fun";
  /*@M6LIB*/
  function who(sender) { try { return ModAPI.util.ustr(sender.getName().getRef ? sender.getName().getRef() : sender.getName()); } catch (e) { return "Someone"; } }
  var BALL = ["It is certain.", "Without a doubt.", "Yes, definitely.", "Most likely.", "Outlook good.", "Signs point to yes.", "Reply hazy, try again.", "Ask again later.",
    "Better not tell you now.", "Cannot predict now.", "Don't count on it.", "My reply is no.", "My sources say no.", "Outlook not so good.", "Very doubtful.", "Ask a creeper."];
  M2.addHelp(ID, "Party Games", [["/roll [sides]", "dice (default 6)"], ["/flip", "coin"], ["/8ball <question>", "magic 8-ball"], ["/rps <rock|paper|scissors>", "rock paper scissors"]]);
  M2.cmd(ID, ["roll", "dice"], { player: false }, function (sender, a) {
    var s = a[0] ? parseInt(a[0], 10) : 6; if (!(s >= 2 && s <= 1000)) return M2.usage(sender, "/roll [2-1000]");
    M6.broadcast("§d⚄ " + who(sender) + " rolled §f" + (1 + Math.floor(Math.random() * s)) + "§d (d" + s + ")");
  });
  M2.cmd(ID, ["flip", "coin"], { player: false }, function (sender) { M6.broadcast("§e● " + who(sender) + " flipped §f" + (Math.random() < 0.5 ? "HEADS" : "TAILS")); });
  M2.cmd(ID, ["8ball", "eightball"], { player: false }, function (sender, a) {
    if (!a.length) return M2.usage(sender, "/8ball <question>");
    M6.broadcast("§9◎ " + who(sender) + " asked: §f" + a.join(" ").slice(0, 80));
    M6.broadcast("§9◎ 8-ball: §f" + BALL[Math.floor(Math.random() * BALL.length)]);
  });
  M2.cmd(ID, "rps", { player: false, tab: function () { return ["rock", "paper", "scissors"]; } }, function (sender, a) {
    var O = ["rock", "paper", "scissors"], me = O.indexOf((a[0] || "").toLowerCase());
    if (me < 0) return M2.usage(sender, "/rps <rock|paper|scissors>");
    var cpu = Math.floor(Math.random() * 3), res = (me - cpu + 3) % 3;
    M6.broadcast("§6✊ " + who(sender) + ": " + O[me] + " vs server: " + O[cpu] + " → §f" + (res === 0 ? "draw" : res === 1 ? who(sender) + " wins!" : "server wins!"));
  });
  M2.log("fun installed");
}
