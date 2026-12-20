#!/usr/bin/env python3
"""Verificações estáticas locais; não substituem teste em navegador."""
from pathlib import Path
import sys
root = Path(__file__).resolve().parents[1]
index = (root / 'index.html').read_text(encoding='utf-8')
allcode = '\n'.join(path.read_text(encoding='utf-8') for path in root.rglob('*.js'))
removed = ['supremo-bridge-config.js', 'bridge-store-to-motoboy.js', 'bridge-store-motoboy-listener.js', 'bridge-store-to-all.js', 'SUPREMO_BRIDGE_CONFIG', 'supremoRestReadCollection', 'supremoRestWrite', 'supremoPublishEvent', 'syncMotoboyToCentral', 'initMotoboyRideListener', 'requestMarketplaceCourier', '__bridge2OrderWatcher']
for token in removed:
    if token in index or token in allcode:
        print('FAIL: resíduo de bridge:', token)
        sys.exit(1)
for token in ['doLogin', 'getFirestore', 'onSnapshot', 'window.__professionalPdvBridge', 'window.TotemModule', 'setupLoginCapture']:
    if token not in index + allcode:
        print('FAIL: marcador ausente:', token)
        sys.exit(1)
for ident in ['motoboy-module-script', 'garcom-module-script', 'totem-module-script']:
    if ident in index:
        print('FAIL: script inline ainda no HTML:', ident)
        sys.exit(1)
for name in ['core/profile-loader.js', 'modules/motoboy/index.js', 'modules/garcom/index.js', 'modules/totem/index.js', 'modules/motoboy/styles.css', 'modules/motoboy/styles-extra.css', 'modules/garcom/styles.css', 'modules/garcom/styles-extra.css']:
    if not (root / name).is_file() or not (root / name).stat().st_size:
        print('FAIL: arquivo esperado ausente/vazio:', name)
        sys.exit(1)
print('PASS: referências às bridges abandonadas ausentes no ponto de trabalho.')
print('PASS: JS e CSS de motoboy, garçom e totem separados do index.')
print('PASS: contratos Firebase, PDV, login e módulos presentes.')
print('NOTE: teste estático; smoke tests de Chromium e subdiretório estão documentados em docs/relatorio-testes.md.')
print('NOT RUN: Firebase real, publicação pública GitHub Pages e fluxos funcionais autenticados.')
