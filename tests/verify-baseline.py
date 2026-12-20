#!/usr/bin/env python3
"""Verifica integridade da cópia original e rastreia referências externas locais."""
from pathlib import Path
import hashlib, re, sys
root = Path(__file__).resolve().parents[1]
source = root / 'original' / 'cardapiooficial.html'
expected = (root / 'docs' / 'original.sha256').read_text().split()[0]
actual = hashlib.sha256(source.read_bytes()).hexdigest()
if actual != expected:
    print(f'FAIL: hash divergente: {actual} != {expected}')
    sys.exit(1)
text = source.read_text(encoding='utf-8')
required_ids = ['motoboy-module-script', 'garcom-module-script', 'totem-module-script', 'order-chat-module', 'food-flow-pix-module']
missing = [x for x in required_ids if f'id="{x}"' not in text]
if missing:
    print('FAIL: blocos esperados ausentes:', ', '.join(missing)); sys.exit(1)
refs = re.findall(r'<script\b[^>]*\bsrc=["\']([^"\']+)', text, re.I)
local = [r.split('?')[0] for r in refs if not re.match(r'^(?:https?:)?//', r)]
missing_files = [r for r in local if not (root / r).exists()]
print('PASS: cópia original íntegra (SHA-256).')
print('Blocos marcados:', ', '.join(required_ids))
print('Referências locais ausentes no upload:', ', '.join(missing_files) or 'nenhuma')
if missing_files:
    print('NOTE: ausência é documentada; não criar stubs para dependências funcionais.')
