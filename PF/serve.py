"""
Abre a visualização 3D no browser.

O main.js é um módulo de JavaScript e o browser não o carrega com duplo clique
(endereços file://), por isso é preciso um servidor local. Este script cria um
servidor na pasta do projeto e abre a página sozinho.

Uso:        python serve.py
Parar:      Ctrl+C no terminal
"""

import functools
import http.server
import webbrowser
from pathlib import Path

PASTA = Path(__file__).resolve().parent     # serve a pasta deste ficheiro, de onde quer que se corra
PORTA = 8000                                

# Servidor de ficheiros do próprio Python, a servir só esta pasta
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=PASTA)

with http.server.ThreadingHTTPServer(("127.0.0.1", PORTA), handler) as servidor:
    url = f"http://127.0.0.1:{PORTA}/index.html"
    print(f"Visualização em {url}  (Ctrl+C para parar)")
    webbrowser.open(url)                    # abre o browser predefinido
    servidor.serve_forever()
