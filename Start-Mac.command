#!/bin/bash
# Mac: double-click to run (first time: right-click > Open)
cd "$(dirname "$0")"
PORT=8765
( sleep 1; open "http://localhost:$PORT/" ) &
python3 - "$PORT" <<'EOF'
import http.server, sys
H = http.server.SimpleHTTPRequestHandler
H.extensions_map.update({'.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm'})
print("Conductor running at http://localhost:%s/  (close this window to stop)" % sys.argv[1])
http.server.ThreadingHTTPServer(('localhost', int(sys.argv[1])), H).serve_forever()
EOF
