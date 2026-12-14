#!/usr/bin/env python3
"""A fake AI service for trying the debug APK without spending money.

It speaks the OpenAI-compatible shapes the app uses:
  POST /v1/chat/completions   first draft uses a character outside the library, the repair is clean
  POST /v1/images/generations a flat shape on a white backdrop (b64_json and url replies alternate)
  GET  /img/<n>.png           where the url replies point

In the debug APK set both services to 「其他（OpenAI 兼容接口）」, address http://10.0.2.2:8790/v1
(the emulator's name for this Mac), any model name, and the key below.
Debug builds only: release builds refuse plain http.
"""
import base64, http.server, json, re, struct, sys, zlib

KEY = 'mock-key-zizi'
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8790
COLORS = [(140, 90, 43), (60, 125, 217), (233, 120, 79), (80, 160, 90), (200, 70, 120)]
state = {'images': 0}


def png(width, height, pixel):
    rows = b''.join(b'\x00' + b''.join(bytes(pixel(x, y)) for x in range(width)) for y in range(height))
    chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows, 6)) + chunk(b'IEND', b'')


def is_background(prompt):
    return '横向' in prompt  # The app's background prompts ask for a landscape scene.


def picture(n, prompt):
    color = COLORS[n % len(COLORS)]
    if is_background(prompt):
        sky, ground = (150 + n * 20 % 80, 190, 230), (120, 170 + n * 15 % 60, 100)
        return png(320, 240, lambda x, y: ground if y > 160 - x // 8 else sky)
    def pixel(x, y):
        dx, dy = x - 128, y - 140
        if dx * dx + dy * dy < 80 * 80 or (dx + 50) ** 2 + (y - 60) ** 2 < 28 ** 2 or (dx - 50) ** 2 + (y - 60) ** 2 < 28 ** 2:
            return (255, 255, 255) if (abs(dx + 28) < 9 or abs(dx - 28) < 9) and abs(dy + 10) < 9 else color
        return (255, 255, 255)
    return png(256, 256, pixel)


def section(text, name):
    match = re.search(f'【{name}】([^\\n]*)', text)
    return match.group(1).split() if match else []


def story(request_text, repaired):
    chars, words = section(request_text, '可用的字'), section(request_text, '可用的词')
    targets = [t for t in section(request_text, '这次要练的字') if t != '不指定']
    entries = [e for e in chars + words if e not in ('（没有）',)] or ['我']
    pool = targets + [e for e in entries if e not in targets]
    lines = []
    for i in range(4):
        picked = [pool[(i * 3 + k) % len(pool)] for k in range(3)]
        lines.append(''.join(picked) + ('？' if i % 2 == 0 else '。'))
    if not repaired:
        lines[2] = lines[2][:-1] + '睡觉了。'
    hero = next((w for w in words if len(w) <= 4), '小熊')
    return {
        'title': lines[0][:-1][:6],
        'pages': [
            {'lines': [lines[0]], 'background': {'new': 'b1', 'name': '草地', 'prompt': '一片绿色草地和蓝天的背景'}, 'stickers': [{'new': 'n1', 'name': hero, 'prompt': f'{hero}，圆圆的，笑眯眯', 'at': 'center'}]},
            {'lines': [lines[1]], 'background': {'new': 'b1'}, 'stickers': [{'new': 'n1', 'at': 'left'}, {'new': 'n2', 'name': '皮球', 'prompt': '一个红色的皮球', 'at': 'right', 'size': 'small'}]},
            {'lines': [lines[2]], 'background': {'new': 'b1'}, 'stickers': [{'new': 'n2', 'at': 'center'}]},
            {'lines': [lines[3]], 'background': None, 'stickers': [{'new': 'n1', 'at': 'center'}]},
        ],
    }


class Handler(http.server.BaseHTTPRequestHandler):
    def reply(self, status, body, kind='application/json'):
        data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        match = re.fullmatch(r'/img/(\d+)\.png', self.path)
        if not match:
            return self.reply(404, {'error': {'message': 'not found'}})
        self.reply(200, picture(int(match.group(1)), ''), 'image/png')

    def do_POST(self):
        if self.headers.get('Authorization') != f'Bearer {KEY}':
            return self.reply(401, {'error': {'message': 'wrong key'}})
        body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))) or b'{}')
        if self.path == '/v1/chat/completions':
            messages = [m for m in body.get('messages', []) if m.get('role') != 'system']
            first = messages[0]['content'] if messages else ''
            text = json.dumps(story(first, repaired=len(messages) > 1), ensure_ascii=False)
            return self.reply(200, {'choices': [{'message': {'role': 'assistant', 'content': text}, 'finish_reason': 'stop'}]})
        if self.path == '/v1/images/generations':
            n = state['images'] = state['images'] + 1
            if n % 2:
                data = base64.b64encode(picture(n, body.get('prompt', ''))).decode()
                return self.reply(200, {'data': [{'b64_json': data}]})
            # A url reply, which the app downloads natively. /img/<n>.png always draws a sticker.
            if is_background(body.get('prompt', '')):
                data = base64.b64encode(picture(n, body['prompt'])).decode()
                return self.reply(200, {'data': [{'b64_json': data}]})
            return self.reply(200, {'data': [{'url': f'http://10.0.2.2:{PORT}/img/{n}.png'}]})
        self.reply(404, {'error': {'message': 'not found'}})

    def log_message(self, fmt, *args):
        sys.stderr.write('mock: ' + fmt % args + '\n')


if __name__ == '__main__':
    print(f'mock AI on http://127.0.0.1:{PORT}/v1  key: {KEY}', flush=True)
    http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
