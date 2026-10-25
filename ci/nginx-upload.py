#!/usr/bin/env python3
"""Exercise the shipped proxy config on temporary ports without root or live data."""
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import threading
import time


class API(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def do_POST(self):
        if self.path == '/files/upload':
            body = b'{"error":{"code":"unauthorized"}}'
            self.send_response(401)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Connection', 'close')
            self.end_headers()
            self.wfile.write(body)
            self.close_connection = True
            return
        size = int(self.headers['Content-Length'])
        assert len(self.rfile.read(size)) == size
        body = json.dumps({'data': {'size': size}}).encode()
        self.send_response(201)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


def main():
    nginx = shutil.which('nginx')
    if not nginx:
        print('Nginx upload fixture skipped: nginx is not installed')
        return
    backend = ThreadingHTTPServer(('127.0.0.1', 0), API)
    worker = threading.Thread(target=backend.serve_forever, daemon=True)
    worker.start()
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        port = listener.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix='hsoj-proxy-ci-') as directory:
        root = Path(directory)
        site = (Path(__file__).resolve().parents[1] / 'deploy/hsoj-production.nginx').read_text()
        site = site.replace('listen 81;', f'listen 127.0.0.1:{port};')
        site = site.replace('listen [::]:81;', '')
        site = site.replace('root /srv/HsOJ;', f'root {root};')
        site = site.replace('127.0.0.1:8080', f'127.0.0.1:{backend.server_port}')
        config = root / 'nginx.conf'
        config.write_text(f'''pid {root}/nginx.pid;
error_log {root}/error.log;
events {{ worker_connections 64; }}
http {{
access_log off;
client_body_temp_path {root}/body;
proxy_temp_path {root}/proxy;
fastcgi_temp_path {root}/fastcgi;
uwsgi_temp_path {root}/uwsgi;
scgi_temp_path {root}/scgi;
{site}
}}
''')
        subprocess.run([nginx, '-p', str(root), '-c', str(config), '-t'], check=True, capture_output=True)
        process = subprocess.Popen([nginx, '-p', str(root), '-c', str(config), '-g', 'daemon off;'], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        try:
            for _ in range(100):
                try:
                    with socket.create_connection(('127.0.0.1', port), timeout=.1):
                        break
                except OSError:
                    time.sleep(.02)
            else:
                raise RuntimeError('Temporary proxy did not start')
            conn = HTTPConnection('127.0.0.1', port, timeout=10)
            conn.request('POST', '/api/problems/fixture/files', body=b'x' * (2 << 20))
            response = conn.getresponse()
            assert response.status == 201
            assert json.loads(response.read())['data']['size'] == 2 << 20
            conn.close()

            # With request buffering disabled, auth is checked before file bytes.
            conn = HTTPConnection('127.0.0.1', port, timeout=10)
            conn.putrequest('POST', '/api/files/upload')
            conn.putheader('Content-Length', str(2 << 20))
            conn.endheaders()
            response = conn.getresponse()
            assert response.status == 401
            assert json.loads(response.read())['error']['code'] == 'unauthorized'
            conn.close()

            # Exercise a proxy-generated 413 without sending a huge body.
            conn = HTTPConnection('127.0.0.1', port, timeout=10)
            conn.putrequest('POST', '/api/files/upload')
            conn.putheader('Content-Length', str((204 << 20) + 1))
            conn.endheaders()
            response = conn.getresponse()
            assert response.status == 413
            assert response.headers['Content-Type'].startswith('application/json')
            assert json.loads(response.read())['error']['code'] == 'request_too_large'
            conn.close()

            backend.shutdown()
            backend.server_close()
            conn = HTTPConnection('127.0.0.1', port, timeout=10)
            conn.request('POST', '/api/files/upload', body=b'fixture')
            response = conn.getresponse()
            assert response.status == 503
            assert json.loads(response.read())['error']['code'] == 'service_unavailable'
            conn.close()
            print('Proxy: 2 MiB upload forwarded; oversize and unavailable API return JSON')
        finally:
            process.terminate()
            try:
                process.communicate(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.communicate()
            backend.shutdown()
            backend.server_close()
            worker.join(timeout=5)


if __name__ == '__main__':
    main()
