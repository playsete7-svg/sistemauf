# Cardápio Real — pacote de refatoração incremental

Este pacote contém a aplicação original trabalhada em uma cópia, com extração física de módulos de motoboy, garçom e totem; folha de estilos comum e runtime Firebase separados do documento HTML; e carregamento tardio para módulos operacionais, Chart.js e Leaflet. **Esta é uma refatoração incremental, não uma separação completa por perfil.** O cliente e a administração continuam amplamente acoplados ao runtime/markup comuns e são carregados no bootstrap. Leia `docs/relatorio-tecnico.md` e `docs/relatorio-testes.md` antes de publicar.

## Arquivos

- `index.html`: ponto de entrada único.
- `core/app-runtime.js`: runtime legado Firebase/Firestore compartilhado, externalizado do HTML.
- `core/app.css`: estilos comuns externalizados.
- `core/profile-loader.js`: lista controlada de imports e roteamento de módulos.
- `modules/motoboy/`, `modules/garcom/`, `modules/totem/`: JS e CSS extraídos e carregados sob demanda.
- `original/cardapiooficial.html`: cópia de referência do arquivo recebido; não é carregada pela aplicação.
- `docs/`: auditoria, dependências e relatórios finais.
- `tests/`: verificações estáticas reproduzíveis.

## Executar localmente

Requer Python 3 apenas para servir localmente (não é requisito de produção):

```bash
python3 -m http.server 8000
```

Abra `http://localhost:8000/`. ES Modules não são suportados de forma confiável por `file://`; use HTTP local. O projeto não precisa de processo Node.js em produção.

## Publicar no GitHub Pages

1. Extraia o ZIP mantendo a hierarquia inteira de diretórios.
2. Envie o conteúdo do diretório do projeto para um repositório GitHub. O `index.html` deve estar na raiz publicada (ou na pasta selecionada como fonte do Pages).
3. No repositório, abra **Settings → Pages**, selecione a branch e a pasta que contém `index.html` e salve.
4. Aguarde a URL publicada. O carregador usa imports e CSS relativos; foi feita uma simulação local sob `/github-pages-fixture/`, que confirmou essas requisições no subdiretório. Isso não substitui uma publicação real.
5. Confirme no Firebase Console que a origem final do Pages está permitida nos domínios autorizados de Firebase Authentication. Não altere as regras Firestore para contornar falhas de autorização.
6. Faça login com contas e dados de teste autorizados e verifique as operações que a sua loja usa. Não use dados fictícios nos serviços de produção.

A aplicação depende de rede e dos serviços externos que já aparecem no projeto (Firebase, Google Fonts e, conforme a área, Chart.js/Leaflet). O teste não confirmou disponibilidade, configuração de domínio, regras Firestore nem credenciais do projeto Firebase real.

## Verificações locais

```bash
python3 tests/verify-baseline.py
python3 tests/verify-project.py
find . -name '*.js' -print0 | xargs -0 -n1 node --check
```

Os testes estáticos não verificam autenticação Firebase, permissões, dados reais, persistência remota, regras de segurança nem listeners em Firestore. O que foi efetivamente observado no navegador está registrado em `docs/relatorio-testes.md`.

## Limitações conhecidas

O pacote não deve ser interpretado como comprovante de que todos os critérios da especificação foram concluídos. O cliente e o administrador não têm pontos de entrada/HTML/CSS integralmente independentes; o `core/app-runtime.js` é grande e é carregado no início; e testes completos com Firebase real, listeners, escrita, publicação pública e comparação visual de ponta a ponta não foram possíveis. A integração externa por bridges foi abandonada pela proprietária e suas referências foram retiradas; por isso, a sincronização motoboy↔sistema externo associada a elas não faz parte deste pacote. Detalhes e impacto estão nos relatórios.
