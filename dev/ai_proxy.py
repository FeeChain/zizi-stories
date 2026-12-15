#!/usr/bin/env python3
"""Lets the debug APK on the emulator use a real AI service without its key ever entering the app.

The app talks to this proxy with the local test key; the proxy swaps in the real key from an
environment variable on this Mac and forwards the request unchanged.

  GEMINI_API_KEY=... python3 dev/ai_proxy.py
  # default: http://127.0.0.1:8791/v1beta/openai/...  ->  https://generativelanguage.googleapis.com/v1beta/openai/...

In the debug APK keep the Gemini presets, change the text address to http://10.0.2.2:8791/v1beta/openai
and the image address to http://10.0.2.2:8791/v1beta, and use the key mock-key-zizi. Only chat and
image requests are forwarded (OpenAI-style, Gemini's own :generateContent and Model Studio's own image
API); nothing is logged but the path, status and time.

For Qwen (阿里云百炼), point it at Model Studio and use the 通义千问 presets with the addresses
http://10.0.2.2:8792/compatible-mode/v1 (text) and http://10.0.2.2:8792/api/v1 (image):

  QWEN_KEY=... ZIZI_KEY_VAR=QWEN_KEY ZIZI_UPSTREAM=https://dashscope.aliyuncs.com python3 dev/ai_proxy.py 8792
"""
import http.server, os, sys, time, urllib.error, urllib.request

LOCAL_KEY = 'mock-key-zizi'
UPSTREAM = os.environ.get('ZIZI_UPSTREAM', 'https://generativelanguage.googleapis.com')
KEY_VAR = os.environ.get('ZIZI_KEY_VAR', 'GEMINI_API_KEY')
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8791
ALLOWED = ('/chat/completions', '/images/generations', ':generateContent', '/multimodal-generation/generation')


class Handler(http.server.BaseHTTPRequestHandler):
    def fail(self, status, message):
        data = ('{"error":{"message":"%s"}}' % message).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        native = self.path.endswith(':generateContent')
        sent = self.headers.get('x-goog-api-key') if native else (self.headers.get('Authorization') or '').removeprefix('Bearer ')
        if sent != LOCAL_KEY:
            return self.fail(401, 'wrong local key')
        if not self.path.endswith(ALLOWED) or '..' in self.path:
            return self.fail(404, 'not forwarded')
        body = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        request = urllib.request.Request(UPSTREAM + self.path, data=body, method='POST', headers={
            'Content-Type': 'application/json',
            **({'x-goog-api-key': os.environ[KEY_VAR]} if native else {'Authorization': f'Bearer {os.environ[KEY_VAR]}'})})
        started = time.time()
        try:
            with urllib.request.urlopen(request, timeout=300) as response:
                status, data, kind = response.status, response.read(), response.headers.get('Content-Type', 'application/json')
        except urllib.error.HTTPError as error:
            status, data, kind = error.code, error.read(), error.headers.get('Content-Type', 'application/json')
        except Exception as error:  # Network trouble: report it the way a service would.
            return self.fail(502, type(error).__name__)
        sys.stderr.write(f'proxy: {self.path} -> {status} in {time.time() - started:.1f}s, {len(data)} bytes\n')
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt, *args):
        pass


if __name__ == '__main__':
    if not os.environ.get(KEY_VAR):
        raise SystemExit(f'Set {KEY_VAR} first.')
    print(f'proxy on http://127.0.0.1:{PORT} -> {UPSTREAM}', flush=True)
    http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
