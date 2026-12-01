"""Build and preview the standalone site, including byte-range video seeking."""
import argparse
import re
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from build import build


class Handler(SimpleHTTPRequestHandler):
    prefix = ''

    def translate_path(self, path):
        # Works directly, behind a path-preserving remote development proxy,
        # and when mounted under a URL prefix such as /osav.
        path = re.sub(r'^/proxy/\d+(?=/|$)', '', path) or '/'
        if self.prefix:
            path = re.sub(r'^' + re.escape(self.prefix) + r'(?=/|$)', '', path) or '/'
        return super().translate_path(path)

    def send_head(self):
        if self.prefix:
            parts = urlsplit(self.path)
            if parts.path in (self.prefix, '/'):
                target = self.prefix + '/' + (('?' + parts.query) if parts.query else '')
                self.send_response(301)
                self.send_header('Location', target)
                self.end_headers()
                return None
        self.byte_range = None
        path = Path(self.translate_path(self.path))
        requested = self.headers.get('Range')
        if not requested or not path.is_file():
            return super().send_head()
        size = path.stat().st_size
        match = re.fullmatch(r'bytes=(\d*)-(\d*)', requested)
        if match and any(match.groups()) and size:
            start = int(match[1]) if match[1] else max(0, size-int(match[2]))
            end = min(int(match[2]), size-1) if match[1] and match[2] else size-1
        else:
            start, end = 1, 0
        if start > end or start < 0:
            self.send_response(416)
            self.send_header('Content-Range', f'bytes */{size}')
            self.end_headers()
            return None
        stream = path.open('rb')
        stream.seek(start)
        self.byte_range = (start, end)
        self.send_response(206)
        self.send_header('Content-Type', self.guess_type(str(path)))
        self.send_header('Content-Length', str(end-start+1))
        self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        self.end_headers()
        return stream

    def end_headers(self):
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def copyfile(self, source, outputfile):
        try:
            if self.byte_range is None:
                return super().copyfile(source, outputfile)
            remaining = self.byte_range[1]-self.byte_range[0]+1
            while remaining:
                data = source.read(min(65536, remaining))
                if not data:
                    break
                outputfile.write(data)
                remaining -= len(data)
        except (BrokenPipeError, ConnectionResetError):
            pass


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=5180)
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--no-build', action='store_true', help='Serve an existing dist without rebuilding')
    parser.add_argument('--prefix', default='', help='Mount the site under a URL path, e.g. /osav')
    args = parser.parse_args()
    if not args.no_build:
        build()
    directory = Path(__file__).resolve().parents[1] / 'dist'
    if not (directory / 'index.html').is_file():
        parser.error('No static build found. Run without --no-build.')
    Handler.prefix = '/' + args.prefix.strip('/') if args.prefix.strip('/') else ''
    server = ThreadingHTTPServer((args.host, args.port), partial(Handler, directory=str(directory)))
    print(f'Preview: http://{args.host}:{args.port}{Handler.prefix}/', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
