# Relatório de testes

## Ambiente e limitações

Executado em Chromium headless/Playwright no sandbox, via servidor HTTP local, sem usar conta nem banco de produção. Os testes de perfil carregam os módulos diretamente pela API interna para verificar a divisão de recursos; **não representam login ou autorização validados**. Viewport operacional: 390 × 844 px.

## Testes aprovados

| Teste | Resultado observado |
|---|---|
| Integridade da cópia de origem | SHA-256 do original e de `original/cardapiooficial.html` idênticos: `d006fa41a33104d2057464cca3c9f7a6b4e80569d01c0b571ced2a64acba0e17`. |
| Verificação estática do baseline | `python3 tests/verify-baseline.py` passou; o script documenta que bridges estavam ausentes e não cria stubs. |
| Verificação estática do projeto | `python3 tests/verify-project.py` passou para os marcadores e extrações que verifica. |
| Sintaxe dos arquivos JavaScript | `node --check` executado para todos os `.js` do projeto no momento da validação; sem erros. |
| Entrada HTTP e tela inicial | `index.html` abriu no Chromium via HTTP. |
| Carregamento inicial | Na amostra de rede, não houve requisição inicial a Chart.js, Leaflet ou arquivos `modules/`. |
| Roteamento por carregador | Pedidos diretos para `motoboy`, `garcom` e `totem` requisitaram apenas o JS e CSS correspondentes; em cada caso a API `*ModuleReady`/`TotemModule` ficou disponível, sem `pageerror` nem resposta HTTP 4xx/5xx. A CSS do totem é embutida pelo próprio módulo; não há arquivo CSS externo do totem. |
| Lista controlada | Perfil desconhecido foi rejeitado pela Promise do carregador. |
| Chart.js | Acionar `#tabSales` carregou Chart.js via jsDelivr e deixou `window.Chart` disponível; esse ensaio não autenticou um administrador. |
| GitHub Pages em subdiretório (simulação) | Aberto sob `/github-pages-fixture/index.html`; HTML, `core/app.css`, `core/profile-loader.js`, `core/app-runtime.js` e `modules/totem/index.js` requisitados no subdiretório, sem erros de página nem falhas HTTP. É simulação local, não publicação pública. |
| Largura móvel | Após carregamento direto de cada módulo operacional a 390 px, `documentElement.scrollWidth` e `body.scrollWidth` foram 390 px. Isso testa overflow horizontal grosseiro, não equivalência visual ou fluxos móveis completos. |
| Console de erro de página | Sem eventos `pageerror` nos smoke tests descritos. |

## Não testado ou não comprovado

- Login real de cliente, administrador, garçom, motoboy ou totem com credenciais autorizadas; a senha/identificação fictícia de totem não é prova de acesso válido.
- Autorização e permissões, Firebase Authentication, regras do Firestore, leituras/gravações, `onSnapshot`, listeners duplicados ou sua limpeza no encerramento.
- Fluxos de checkout, pedido, Pix, cupons/fidelidade, reviews, estoque, PDV, mesas, relatórios, administração e ciclo ponta a ponta de motoboy.
- Publicação efetiva em GitHub Pages, configuração da origem no Firebase, MIME type do host final ou tráfego/erros na infraestrutura de produção.
- Comparação de screenshot do baseline e versão refatorada, responsividade completa, navegadores além de Chromium, desempenho medido ou economia líquida total do payload inicial.
- Cobertura da ausência de bridges em sistemas externos: a candidatura de motoboy deixou de sincronizar com o serviço abandonado conforme autorizado.

## Interpretação

Os resultados comprovam que a cópia abre por HTTP, que os três módulos separados podem ser importados sob demanda pelo carregador e que caminhos relativos funcionaram na simulação de subdiretório. Não comprovam preservação integral do sistema, autenticação Firebase, operações de banco, isolamento dos perfis cliente/admin ou prontidão para produção. `tests/verify-project.py` é um verificador estático, não um teste de aceitação funcional.

## Atualização visual — validação local

- O painel administrativo foi exposto somente na fixture de teste, sem autenticação real. A seção Aparência abriu e os botões **Claro**/**Escuro** alternaram `data-theme` na raiz da página.
- O seletor de cor mudou a variável de marca e a cor de contraste do texto dos botões; tema e cor foram salvos em `localStorage` e permaneceram após recarregar a página.
- Chromium confirmou superfícies claras em amostras de cliente, financeiro, estoque, contas penduradas, motoboy, garçom e totem. A cor principal personalizada refletiu-se na variável de marca e em ações de PDV e totem; a alternância Claro/Escuro funcionou nos dois sentidos, e as preferências persistiram após recarga. A seção Aparência não teve overflow horizontal a 320 px; não foram observados `pageerror` no ensaio final.
- Tipografia: `Inter` carregou no Chromium e foi confirmada por estilo calculado na interface base, cliente, administração, motoboy, garçom, totem e checkout Pix; legendas pequenas ficaram em 12 px. A família permaneceu consistente após alternar os temas; não houve overflow a 320 px nem erros de página.
- A correção posterior implementa `appearance` no documento `config/cardapioData`: alterações feitas pela administração são enviadas ao Firestore; a preferência é aplicada no carregamento em outros dispositivos e sessões abertas a acompanham por listener. `localStorage` permanece apenas como cache local/fallback.
- Não foi feita gravação de teste no Firestore real, nem verificação autenticada de permissões ou teste ponta a ponta entre dois dispositivos. A sincronização depende de rede e de autorização de escrita em `config/cardapioData`; esse ponto deve ser confirmado no ambiente Firebase da loja. Os fluxos operacionais de cada perfil também não foram submetidos a teste ponta a ponta nesta etapa.


## Ajustes solicitados em 20/12/2026

- **Localização da loja:** Chromium executou a ação do botão com uma posição geográfica mockada e resposta de reverse geocoding local. O endereço de teste e as coordenadas apareceram nos campos e o aviso orientou salvar as configurações. A permissão física do navegador, o serviço LocationIQ público e a gravação no Firestore não foram testados.
- **Financeiro:** um pedido com estado cancelado e pagamento pendente foi exibido como “Pedido cancelado”. No acesso administrativo local, a aba e o cabeçalho exibem “Financeiro”/“Módulo Financeiro”; a nota do painel foi generalizada, sem citar a marca do provedor. Os identificadores internos da integração foram preservados; a validação foi somente de leitura e não alterou pedidos ou configurações.
- **Limite do timer Pix:** o timer de cinco minutos existente muda a interface do checkout para “Este Pix expirou”, mas não grava por si só a expiração no Firestore; o fluxo atual também não persiste `expiresAt` no pedido. O Financeiro apresenta o cancelamento quando o estado do pedido/pagamento é atualizado para expirado/cancelado. Não foi validado se o Worker/webhook de produção grava essa transição após cinco minutos.
- **Tema de contas penduradas:** com fixture temporária em localStorage isolado, o painel, o resumo e a tabela foram renderizados com superfícies dark no Chromium. Nenhuma conta real foi criada ou modificada.
- **Regressões de código:** `node --check` passou para todos os arquivos JavaScript e os verificadores estáticos existentes passaram após as alterações. Nenhum erro de página nem HTTP 4xx/5xx ocorreu no smoke test local.
