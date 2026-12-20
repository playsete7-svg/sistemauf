# Auditoria técnica — Cardápio Real

## Integridade e método

- Fonte original: `/home/ubuntu/upload/cardapiooficial.html`; cópia de referência entregue em `original/cardapiooficial.html`.
- SHA-256 conferido: `d006fa41a33104d2057464cca3c9f7a6b4e80569d01c0b571ced2a64acba0e17`.
- A fonte não foi alterada. O trabalho foi feito sobre cópia e as mudanças finais foram verificadas com scripts estáticos e Chromium headless. O método e limites estão em `relatorio-testes.md`.

## Inventário observado na fonte

A fonte tinha aproximadamente 1,54 MB, múltiplos scripts clássicos e módulos, estilos embutidos, handlers inline e dependências globais entre markup, DOM e funções globais. A contagem estática original observou 31 tags script, 60 blocos style, cerca de 752 declarações textuais de função e 846 valores id (inclui repetições; não são métricas AST).

### Áreas e fluxos presentes no código

- Cliente/cardápio: autenticação/cadastro, perfil, endereços, carrinho/checkout, pedidos, cupons/fidelidade, avaliações/indicações e acompanhamento.
- Administração: cardápio/categorias/produtos, pedidos/clientes, configurações, cupons, relatórios, equipe, motoboys, PDV, estoque, fiado e pagamentos.
- Motoboy: sessão, fila/ofertas, presença/localização, mapa/rota, status, cancelamento e conclusão.
- Garçom: sessão, mesas/comandas, catálogo, cozinha e fluxo de pedido.
- Totem: credenciais/sessão, catálogo, adicionais, carrinho/pedido, timeout e administração/histórico.
- Extensões: chat, flyers/marketing, Pix e ajustes incrementais de UI.

Esta lista é inventário de código, não certificação de testes de ponta a ponta.

## Stack, dados e dependências

O runtime utiliza Firebase modular 9.1.0, Authentication e Firestore, com exposição de serviços/funções globais. O código usa `onSnapshot`, consultas/leitura/escrita e estado em memória/localStorage. Coleções encontradas incluem `garcons`, `motoboys`, `orders`, `referrals`, `reviews`, `userCoupons`, `users`, além de documentos/configuração e coleções auxiliares do cardápio. Foram encontradas dependências de Google Fonts, Chart.js e Leaflet.

## Bridges ausentes e tratamento autorizado

A fonte referenciava `supremo-bridge-config.js`, `bridge-store-to-motoboy.js`, `bridge-store-motoboy-listener.js` e `bridge-store-to-all.js`, não presentes no upload. A proprietária esclareceu que eram de outro sistema abandonado e autorizou contorná-las/remover suas referências. Não foram criados stubs. Consequência conhecida: sincronização da candidatura de motoboy com o sistema externo das bridges não está incluída nem comprovada.

## Fronteiras e dependências

- Motoboy e garçom dependem de elementos DOM compartilhados, Firebase, estado global e lógica de pedidos/PDV.
- Totem expõe API `window.TotemModule` e depende de cardápio, pedidos e interfaces comuns.
- Cliente e administração compartilham runtime, dados e grande parte do markup; múltiplos scripts complementares dependem dos mesmos globals/IDs.
- Scripts inline, listeners, timers, observadores e callbacks significam que a mera transferência para ES Modules pode mudar escopo e ordem. Os módulos extraídos mantêm bridges globais do legado quando existentes.

## Resultado da refatoração e fronteira de conclusão

Foram extraídos motoboy, garçom e totem, CSS próprio de motoboy/garçom, stylesheet comum, runtime e carregador de perfil. Chart.js e Leaflet foram movidos para carregamento tardio nos fluxos identificados. A prova de rede local está descrita no relatório de testes.

O HTML de cliente/admin e vários scripts compartilhados permanecem no núcleo. O runtime de 426.848 bytes e o CSS comum de 245.916 bytes são solicitados no carregamento inicial. Assim, a meta de carregar exclusivamente cada ambiente e de separar também todo o HTML/CSS/JS de cliente/admin não foi alcançada. Não se afirma conclusão integral dos critérios de aceitação.

## Riscos que permanecem

1. Firebase real, autenticação, permissões, listeners, leituras/escritas e fluxos de negócio não foram testados com conta/ambiente autorizado.
2. A limpeza universal de listeners/timers na troca/saída de perfil e a ausência de duplicações não foi comprovada.
3. A compatibilidade GitHub Pages foi simulada em subdiretório local; não houve deploy real.
4. Layout/responsividade foi verificado apenas por smoke test de overflow em viewport móvel, sem comparação visual com baseline.
5. Código cliente/admin permanece acoplado e impede afirmar lazy loading completo por todos os perfis.
