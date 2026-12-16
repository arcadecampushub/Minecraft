"""Split a single-file Eaglercraft build into index.html + classes.js + *.epk.
usage: split.py IN.html OUTDIR"""
import sys, re, base64, hashlib, os
src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
raw = open(src, 'rb').read()
crlf = b'\r\n' in raw[:5000]
s = raw.decode('utf-8')
HEAD = '\n"use strict";\nif(typeof window !== "undefined") window.eaglercraftXClientScriptElement = document.currentScript;'
if crlf: HEAD = HEAD.replace('\n', '\r\n')
tag = '<script type="text/javascript">'
i = s.find(tag + HEAD)
assert i > 0, 'classes script not found'
b0 = i + len(tag); b1 = s.find('</script>', b0)
body = s[b0:b1]
assert len(body) > 20_000_000 and s.find(tag + HEAD, b1) < 0
js = body.encode('utf-8')
h = hashlib.sha256(js).hexdigest()[:10]
open(os.path.join(out, 'classes.js'), 'wb').write(js)
nl = '\r\n' if crlf else '\n'
repl = ('<script type="text/javascript">window.eaglercraftXClientScriptURL = new URL("classes.js?v=%s", location.href).href;</script>' % h
        + nl + '<script type="text/javascript" src="classes.js?v=%s"></script>' % h)
s = s[:i] + repl + s[b1 + len('</script>'):]
# assets: data URLs inside the assetsURI assignment
a = s.find('window.eaglercraftXOpts.assetsURI =')
assert a > 0
end = s.find('\n', a)
seg = s[a:end]
n = [0]
def rep(m):
    data = base64.b64decode(m.group(1))
    assert data[:8] == b'EAGPKG$$', 'not an EPK'
    name = 'assets.epk' if n[0] == 0 else 'assets%d.epk' % n[0]
    n[0] += 1
    open(os.path.join(out, name), 'wb').write(data)
    return '"%s?v=%s"' % (name, hashlib.sha256(data).hexdigest()[:10])
seg2 = re.sub(r'"data:application/octet-stream;base64,([A-Za-z0-9+/=]+)"', rep, seg)
assert n[0] >= 1
s = s[:a] + seg2 + s[end:]
open(os.path.join(out, 'index.html'), 'wb').write(s.encode('utf-8'))
print(out, 'index %.2f MB, classes.js %.1f MB, %d epk' % (len(s.encode())/1e6, len(js)/1e6, n[0]))
