#!/usr/bin/env python3
"""Construit docs/index.html (servi par GitHub Pages) depuis app/index.html.

Usage : python3 scripts/publier_page.py  puis  git add docs && git commit && git push
GitHub Pages republie automatiquement après le push.
"""
import base64
import hashlib
import re
import os
import shutil

URL = "https://ijfkttmezryvbjsuysbl.supabase.co"
ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlqZmt0dG1lenJ5dmJqc3V5c2JsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc1NTQ1MTQsImV4cCI6MjEwMzEzMDUxNH0.5g98kpzqLyXtRZT1TObi2LwiRwNltobk1OIPTeBDWpg"

racine = os.path.join(os.path.dirname(__file__), "..")
html = open(os.path.join(racine, "app", "index.html"), encoding="utf-8").read()
html = html.replace("__SUPABASE_URL__", URL).replace("__ANON_KEY__", ANON)
# Autoriser uniquement le script compilé et le module Excel vérifié.
scripts = re.findall(r"<script>(.*?)</script>", html, re.S)
if len(scripts) != 1:
    raise ValueError("Un seul script embarqué est attendu")
empreinte = base64.b64encode(hashlib.sha256(scripts[0].encode()).digest()).decode()
politique = (
    f"default-src 'none'; base-uri 'none'; form-action 'none'; connect-src {URL}; "
    f"script-src 'sha256-{empreinte}' https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js; "
    "style-src 'unsafe-inline'; img-src 'self' data: blob:; manifest-src 'self'"
)
html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n'
                    f'<meta http-equiv="Content-Security-Policy" content="{politique}">')
os.makedirs(os.path.join(racine, "docs"), exist_ok=True)
open(os.path.join(racine, "docs", "index.html"), "w", encoding="utf-8").write(html)
print("docs/index.html reconstruit —", len(html), "octets. Committez et poussez pour publier.")

for nom in ("manifest.webmanifest", "icone-192.png", "icone-512.png"):
    shutil.copyfile(os.path.join(racine, "app", nom), os.path.join(racine, "docs", nom))
