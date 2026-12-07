# Writes the app icons as PNG files with only the standard library.
# A dark square with a ">_" prompt in the accent colour.
import struct
import sys
import zlib

def png(path, size, pad):
    bg = (18, 19, 20)
    fg = (122, 162, 240)
    px = [[bg] * size for _ in range(size)]
    inner = size - 2 * pad
    t = max(2, inner // 9)

    def rect(x0, y0, x1, y1):
        for y in range(max(0, int(y0)), min(size, int(y1))):
            for x in range(max(0, int(x0)), min(size, int(x1))):
                px[y][x] = fg

    # ">" as two thick diagonal strokes
    cx, cy = pad + inner * 0.22, pad + inner * 0.5
    arm = inner * 0.22
    steps = int(arm * 2)
    for i in range(steps):
        f = i / steps
        x = cx + f * arm
        rect(x, cy - arm + f * arm - t / 2, x + t, cy - arm + f * arm + t / 2)
        rect(x, cy + arm - f * arm - t / 2, x + t, cy + arm - f * arm + t / 2)
    # "_" underline
    rect(pad + inner * 0.52, cy + arm - t / 2, pad + inner * 0.82, cy + arm + t / 2)

    raw = b''.join(b'\x00' + bytes(c for p in row for c in p) for row in px)
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)
    out = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(out)

d = sys.argv[1]
png(f'{d}/icon-192.png', 192, 24)
png(f'{d}/icon-512.png', 512, 64)
png(f'{d}/icon-maskable-512.png', 512, 112)
