"""Exact speed patches for the split EaglerForge builds (1.8.8/classes.js, 1.12.2-fixed/classes.js).

usage: python3 tools/perf-patch.py 1.8.8/classes.js [1.12.2-fixed/classes.js ...]
Patches each file in place, then rewrites the ?v= hash of classes.js in the index.html next to it.
Running it again on a patched file changes nothing. Matches ignore whitespace, so it works on the formatted
build and on the whitespace-stripped one, and on every method layout the builds have used (ModAPI wrapper,
plain declaration, `name$achH = function` behind a stub).

1. EaglercraftRandom.next: the same 48-bit LCG as java.util.Random, worked on plain numbers (two 24-bit
   halves, exact in doubles) instead of BigInt longs. Each call used to build ~7 BigInt heap objects, and
   the game calls it constantly (ambient particles every tick, mob AI, world generation in the integrated
   server, which loads this same classes.js). While the halves in $_rh/$_rl are current, $seed1 holds the
   shared marker object $rt_achSeed. setSeed and the constructors still write a long into $seed1, and the
   next call then reads the seed from it. Only next() reads $seed1. Checked against Java's algorithm on
   800,000 values per build (setSeed raw and scrambled, every bit width, nextInt powers of two and others).
2. EaglercraftRandom.nextInt, power-of-two bound: (int)((bound * (long)r) >> 31) without BigInt. bound is
   a power of two, so bound * r is exact in a double, and floor() matches the arithmetic shift.
3. GameRules$Value.setValue: return at once when the new value is the string already stored (every field
   it sets is derived from that string, so they would be set to the same values). WorldClient.setWorldTime
   calls it on every tick, and it threw and caught NumberFormatExceptions each time, with stack traces.
4. Mod hooks on virtual methods: the class tables hold `$rt_wrapFunctionN(name)`, which captured the function
   object when the script loaded. Since methods are plain declarations (ModAPI.hooks.methods[name] is an accessor
   that rebinds the name), a mod that replaced such a method was skipped whenever the game called it through an
   object (o.$tick()), e.g. the item/block mods' TextureMap.tick guard, so 1.12.2-fixed crashed at startup with
   those mods on. The entries become `$rt_wrapFunctionN(function (a, b) { return name(a, b); })`, which reads
   the binding at call time, as the old ModAPI wrappers did. Skipped when the build has `name$achH` stubs:
   those already read the current method at call time.
5. index.html, EaglerForge mod loader: it ran whatever fetch() returned without checking the status, so a 503
   or 404 page was run as the mod ("Unexpected token '<'") and the mod was silently missing; a world saved with
   that mod's blocks or items then broke. Now a failed download is retried (3 tries, 1 s and 2 s apart) and then
   handed to the loader's own fallback (a <script src>), which reports the failure."""
import hashlib, os, re, sys

IDC = re.compile(r'[A-Za-z0-9_$]')


def flex(code):
    """Regex for compact JS `code` that allows any whitespace between tokens (a space in `code` = required)."""
    out, prev = [], ''
    for ch in code:
        if ch == ' ':
            out.append(r'\s+'); prev = ' '; continue
        if prev and prev != ' ' and not (IDC.match(prev) and IDC.match(ch)):
            out.append(r'\s*')
        out.append(re.escape(ch)); prev = ch
    return ''.join(out)


def header(name, params):
    """Start of the method body in any layout: `name$achH=function(..){`, `function name(..){` (not a stub),
    or `ModAPI.hooks.methods[`name`]=function(..){`."""
    n, a = re.escape(name), flex('(' + params + '){')
    return re.compile(r'(?:%s\$achH\s*=\s*function\s*|function\s+%s\s*|ModAPI\.hooks\.methods\[`%s`\]\s*=\s*function\s*)%s(?!\s*return\s+%s\$achH)'
                      % (n, n, n, a, n))


POW = ('var $rt_achSeed={achSeed:1},$rt_achPow2=[];'
       'for(var $rt_achI=0;$rt_achI<=48;$rt_achI++)$rt_achPow2.push(Math.pow(2,$rt_achI));')
OLD_NEXT = ('var var$2;var$2=Long_and(Long_add(Long_mul($this.$seed1,Long_create(3740067437,5)),Long_fromInt(11)),'
            'Long_create(4294967295,65535));$this.$seed1=var$2;return Long_lo(Long_shru(var$2,48-$bits|0))')  # minified builds drop the ; before }
NEW_NEXT = ('var hi,lo,s=$this.$seed1;'
            'if(s===$rt_achSeed){hi=$this.$_rh;lo=$this.$_rl;}'
            'else{var l=Long_lo(s);hi=(Long_hi(s)&65535)*256+(l>>>24);lo=l&16777215;}'
            'var t=lo*15525485+11,c=Math.floor(t/16777216);'
            'hi=(hi*15525485+lo*1502+c)%16777216;'
            'lo=t-c*16777216;'
            '$this.$_rh=hi;$this.$_rl=lo;$this.$seed1=$rt_achSeed;'
            'return Math.floor((hi*16777216+lo)/$rt_achPow2[48-$bits|0])|0;')
OLD_NI = 'var$4=Long_lo(Long_shr(Long_mul(Long_fromInt($bound),Long_fromInt($u)),31));'
NEW_NI = 'var$4=Math.floor($bound*$u/2147483648)|0;'
OLD_CTOR = 'a.$seed1=Long_ZERO;a.$enableScramble=0;'
NEW_CTOR = 'a.$seed1=Long_ZERO;a.$_rh=0;a.$_rl=0;a.$enableScramble=0;'
ANCHOR = 'var $rt_imul=$rt_globals.Math.imul'
SETVALUE = ('if(!$rt_resuming()&&$value!==null&&$this.$valueString!==null'
            '&&$rt_ustr($this.$valueString)===$rt_ustr($value))return;')


def sub1(s, rx, repl, what):
    rx = re.compile(rx) if isinstance(rx, str) else rx
    n = len(rx.findall(s))
    if n != 1:
        sys.exit('%s: expected exactly one match, found %d' % (what, n))
    return rx.sub(repl, s, 1)


def patch(path):
    s = open(path, encoding='utf-8', newline='').read()
    done = []
    if '$rt_achSeed' not in s:
        cls = 'nlev_EaglercraftRandom' if 'function nlev_EaglercraftRandom(' in s else 'nle_EaglercraftRandom'
        nxt = re.compile('(' + header(cls + '_next', '$this,$bits').pattern + r')\s*' + flex(OLD_NEXT) + r'\s*;?')
        s = sub1(s, nxt, lambda m: m.group(1) + NEW_NEXT, path + ': EaglercraftRandom.next')
        s = sub1(s, flex(OLD_NI), lambda m: NEW_NI, path + ': nextInt')
        s = sub1(s, flex(OLD_CTOR), lambda m: NEW_CTOR, path + ': EaglercraftRandom constructor')
        s = sub1(s, flex(ANCHOR), lambda m: POW + m.group(0), path + ': runtime anchor')
        done.append('random')
    if not re.search(flex(SETVALUE), s):
        sv = re.compile('(' + header('nmw_GameRules$Value_setValue', '$this,$value').pattern + ')')
        s = sub1(s, sv, lambda m: m.group(1) + SETVALUE, path + ': GameRules$Value.setValue')
        done.append('setValue')
    if '$achH' not in s:
        hookable = set(re.findall(r'Object\.defineProperty\(\s*ModAPI\.hooks\.methods\s*,\s*`([A-Za-z0-9_$]+)`', s))
        late = [0]
        def thunk(m):
            n, name = int(m.group(1)), m.group(2)
            if name not in hookable:
                return m.group(0)
            late[0] += 1
            a = ','.join('a%d' % i for i in range(n + 1))
            return '$rt_wrapFunction%d(function(%s){return %s(%s)})' % (n, a, name, a)
        s = re.sub(r'\$rt_wrapFunction([0-4])\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\)', thunk, s)
        if late[0]:
            done.append('late-bound virtual methods: %d' % late[0])
    open(path, 'w', encoding='utf-8', newline='').write(s)
    h = hashlib.sha256(s.encode('utf-8')).hexdigest()[:10]
    idx = os.path.join(os.path.dirname(path), 'index.html')
    page = open(idx, encoding='utf-8', newline='').read()
    page2, n = re.subn(r'classes\.js\?v=[0-9a-f]+', 'classes.js?v=' + h, page)
    if n != 2:
        sys.exit(idx + ': expected 2 classes.js?v= references, found %d' % n)
    OLD_FETCH = 'var responseText = isIDBMod ? await getMod(currentMod) : await (await fetch(currentMod)).text();'
    NEW_FETCH = ('var responseText = isIDBMod ? await getMod(currentMod) : await (async function (u) { '
                 'for (var t = 0; ; t++) { try { var r = await fetch(u); if (r.ok) return await r.text(); '
                 'if (t >= 2) throw new Error("HTTP " + r.status); } catch (e) { if (t >= 2) throw e; } '
                 'console.log("[EaglerML] retrying " + u); await new Promise(function (ok) { setTimeout(ok, 1000 * (t + 1)); }); } })(currentMod);')
    if OLD_FETCH in page2:
        page2 = page2.replace(OLD_FETCH, NEW_FETCH, 1)
        print(idx + ': mod downloads checked and retried')
    open(idx, 'w', encoding='utf-8', newline='').write(page2)
    print('%s: %s; classes.js?v=%s' % (path, ', '.join(done) or 'already patched', h))


for p in sys.argv[1:]:
    patch(p)
