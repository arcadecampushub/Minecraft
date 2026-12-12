import socket,ssl,sys,base64,os,struct,time
def ws_connect(host,port,tls,path='/',timeout=10):
    s=socket.create_connection((host,port),timeout=timeout)
    if tls: s=ssl.create_default_context().wrap_socket(s,server_hostname=host)
    k=base64.b64encode(os.urandom(16)).decode()
    s.send(f"GET {path} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {k}\r\nSec-WebSocket-Version: 13\r\nOrigin: https://arcadecampushub.online\r\n\r\n".encode())
    buf=b''
    while b'\r\n\r\n' not in buf:
        c=s.recv(4096)
        if not c: break
        buf+=c
    head,_,rest=buf.partition(b'\r\n\r\n')
    return s,head.split(b'\r\n')[0].decode(),rest
def send_bin(s,data):
    mask=os.urandom(4); n=len(data)
    hdr=bytes([0x82, 0x80|n]) if n<126 else bytes([0x82,0x80|126])+struct.pack('>H',n)
    s.send(hdr+mask+bytes(b^mask[i%4] for i,b in enumerate(data)))
def recv_frames(s,rest=b'',wait=4):
    s.settimeout(wait); buf=rest; out=[]
    try:
        while True:
            while len(buf)>=2:
                n=buf[1]&0x7f; off=2
                if n==126: n=struct.unpack('>H',buf[2:4])[0]; off=4
                elif n==127: n=struct.unpack('>Q',buf[2:10])[0]; off=10
                if len(buf)<off+n: break
                out.append((buf[0]&0xf,buf[off:off+n])); buf=buf[off+n:]
            c=s.recv(4096)
            if not c: break
            buf+=c
    except Exception: pass
    return out
def check(url):
    from urllib.parse import urlparse
    u=urlparse(url); tls=u.scheme=='wss'; port=u.port or (443 if tls else 80)
    try:
        s,status,rest=ws_connect(u.hostname,port,tls,u.path or '/')
        if '101' not in status: return f'{url}: {status}'
        # host handshake: type=0 (server), version=1, code=""
        send_bin(s,bytes([0x00,0x00,0x01,0x00]))
        fr=recv_frames(s,rest)
        return f'{url}: {status} frames={[(o,d[:12].hex(),len(d)) for o,d in fr]}'
    except Exception as e:
        return f'{url}: ERR {e!r}'
if __name__=='__main__':
    for u in sys.argv[1:]: print(check(u))
