# Relatório técnico — refatoração incremental

## Escopo e integridade

O trabalho foi feito em uma cópia do HTML recebido. A fonte em `original/cardapiooficial.html` mantém o SHA-256 `d006fa41a33104d2057464cca3c9f7a6b4e80569d01c0b571ced2a64acba0e17`, igual ao arquivo de origem conferido no fechamento. O ponto de entrada entregue é `index.html`.

## Alterações verificadas

- Os scripts operacionais de motoboy, garçom e totem foram extraídos para `modules/{motoboy,garcom,totem}/index.js`; motoboy e garçom também têm folhas CSS próprias extraídas.
- `core/profile-loader.js` contém uma lista explícita de imports permitidos e inicia o carregamento de módulo após a rota de login reconhecer o perfil operacional, ou quando a administração abre recursos específicos de garçom/totem. Há aliases controlados para `garçom`, `entregador` e `kiosk`; nomes não reconhecidos são rejeitados.
- Os estilos comuns foram externalizados para `core/app.css`, e o script modular original de runtime Firebase/Firestore foi externalizado para `core/app-runtime.js` preservando seus bindings globais de compatibilidade.
- Chart.js é solicitado ao abrir abas administrativas de vendas/motoboys. Leaflet CSS e JavaScript são introduzidos sob demanda pelo fluxo de mapa do módulo motoboy.
- Referências às bridges abandonadas foram removidas por autorização expressa da proprietária. A candidatura de motoboy não se sincroniza com o serviço externo correspondente ausente; isso é uma diferença funcional deliberada e relevante.

## Ajustes solicitados em 20/12/2026

- O campo de endereço da loja agora tem o botão **Localização**. Ele solicita a posição do navegador, converte coordenadas em endereço por reverse geocoding e preenche também os campos de latitude/longitude. Ao salvar, coordenadas capturadas são usadas diretamente em vez de recalcular o ponto a partir do texto.
- A aba administrativa passou a se chamar **Financeiro**. O painel mostra **Pedido cancelado** quando o estado do pedido indica cancelamento/expiração, ainda que o campo financeiro antigo continue como pendente. Status pagos e de estorno mantêm prioridade.
- O painel de contas penduradas usa superfícies, texto e tabela no tema escuro; o conteúdo e as ações financeiras existentes não foram alterados.

## Arquitetura e dimensões

Estrutura principal: `index.html` (467.434 bytes), `core/app-runtime.js` (430.610 bytes), `core/app.css` (249.006 bytes), `core/theme-system.css` (28.495 bytes), `core/theme-runtime.js` (4.007 bytes), `core/profile-loader.js` (9.941 bytes) e diretórios separados dos três módulos operacionais. O arquivo original era 1.536.686 bytes. A redução do tamanho de `index.html` não equivale à mesma redução no tráfego inicial: runtime Firebase e CSS comuns ainda são carregados no bootstrap.

A modularização real está limitada a três áreas operacionais e recursos selecionados. Grande parte de cliente e administração, o markup das áreas e vários scripts complementares permanecem no HTML/runtime comum. Portanto, não se afirma que cada perfil baixe somente seu ambiente, nem que o sistema agora cumpra isolamento integral de HTML/CSS/JS por perfil.

## Funcionalidades e integração

O código legado de Firebase Authentication, Firestore, dados do cardápio, pedidos e fluxos de cliente/admin foi mantido no núcleo externalizado, e as funções dos módulos operacionais foram transferidas dos blocos originais. Isso é preservação do código-fonte, não comprovação funcional de todas as operações. Não houve acesso/credenciais autorizadas ao projeto para verificar sign-in real, regras Firestore, leitura/escrita, listeners `onSnapshot`, ciclo completo de pedidos ou administração em dados reais.

O runtime continua expondo globals e handlers inline herdados; há dependências cruzadas entre funções de pedido/PDV, DOM compartilhado e módulos. O pacote não introduz uma interface uniforme `mount/unmount` nem garante limpeza universal de timers/listeners. A extração respeitou essas pontes existentes; não afirma eliminar acoplamento ou provar ausência de listeners duplicados.

## Atualização visual — tema e hierarquia

- `core/theme-system.css` centraliza tokens semânticos de fundo, superfície, texto, borda, foco e marca, com variantes clara e escura e refinamentos visuais para cliente, administração/PDV, motoboy, garçom e totem.
- A mesma folha define uma família tipográfica consistente (`Inter`, com fallbacks locais), aplicada aos módulos e componentes que antes misturavam fontes condensadas, monoespaçadas e famílias diferentes; a base é 14 px, com ajuste mínimo para legendas e rótulos pequenos.
- `core/theme-runtime.js` aplica tema e cor principal escolhida, seleciona uma cor de texto contrastante para botões e mantém uma cópia local de contingência em `localStorage` (`cardapio-real-appearance-v1`).
- A seção **Aparência** em Configurações permite alternar entre **Claro** e **Escuro**, escolher a cor principal e restaurar o padrão. Quando a administração altera essas opções, `core/app-runtime.js` grava o objeto `appearance` no documento `config/cardapioData` do Firestore; o carregamento inicial o aplica em outros dispositivos e um listener atualiza sessões abertas. A gravação requer conexão e permissão de escrita no documento da loja; em caso de falha, a preferência permanece aplicada localmente e a interface informa que não houve sincronização.
- As alterações desta etapa são visuais e não modificam regras de pedidos, pagamentos, estoque ou cadastro.

## Compatibilidade e publicação

Os imports dos módulos e folhas CSS usam caminhos relativos à URL do carregador, sem backend ou build de produção. Foi feita simulação de hospedagem em subdiretório local, com HTTP 200 para HTML/CSS/runtime/loader/módulo de totem e sem falhas de recursos locais. Isso indica compatibilidade de caminhos e módulos estáticos nesse teste; não é uma implantação no GitHub Pages nem confirmação de MIME, configuração de Auth, regras ou disponibilidade remota.

## Dependências e riscos operacionais

- Firebase modular: importado no runtime principal.
- Google Fonts: permanecem na carga inicial.
- Chart.js via jsDelivr: lazy no acesso à aba de gráfico.
- Leaflet 1.9.4 via unpkg: carregado no fluxo de mapa do motoboy.
- Bridges locais/externas mencionadas pela fonte não vieram no upload e foram descartadas conforme autorização da proprietária. Seus efeitos de integração não foram substituídos por stubs.

## Conclusão técnica

O artefato é uma cópia íntegra de referência e uma aplicação estática com refatoração parcial comprovada para os módulos operacionais indicados. É possível abrir a tela e carregar os módulos testados no navegador local. Não é correto declarar concluída a especificação integral: segregação de cliente/admin, testes reais Firebase e validação de todos os fluxos ainda estão pendentes. A recomendação é tratar o ZIP como uma etapa de refatoração auditável e não publicar em produção sem validação autenticada com ambiente de teste e aprovação das limitações de integração.
