# Mapa de dependências — versão final da refatoração incremental

## Estrutura e responsabilidade

| Área/arquivo | Papel atual | Dependências e limites |
|---|---|---|
| `index.html` | Tela/markup legado e ponto de entrada | Mantém grande parte do markup e estrutura de cliente/admin compartilhada. |
| `core/app-runtime.js` | Script Firebase principal externalizado | Auth, Firestore, estado global, funções compartilhadas; cliente/admin permanecem acoplados e o script carrega no bootstrap. |
| `core/app.css` | CSS comum externalizado | Muitos estilos globais e de áreas que ainda compartilham o markup; é carregado no início. |
| `core/profile-loader.js` | Lista controlada, carregamento de perfil/recursos e roteamento | Caminhos relativos; perfil de staff localizado em arrays em memória ou leitura Firestore legada; não substitui segurança de Firebase. |
| `modules/motoboy/index.js` | Lógica extraída de motoboy | Estado/DOM/Firebase legados, geolocalização; injecta Leaflet ao usar mapa. CSS: `styles.css`, `styles-extra.css`. |
| `modules/garcom/index.js` | Lógica extraída de garçom | Ponte PDV legada, dados/Firestore/DOM compartilhados. CSS: `styles.css`, `styles-extra.css`. |
| `modules/totem/index.js` | Lógica extraída de totem | API global `window.TotemModule`, cardápio/pedidos e áreas comuns; CSS próprio é injetado pelo módulo. |
| Chart.js | Biblioteca de gráficos | Carregada pelo loader quando a aba de vendas ou motoboys é acionada. |
| Leaflet | Biblioteca de mapa | JS/CSS de CDN carregados no fluxo de mapa do módulo motoboy. |
| Chat, Pix, marketing e scripts incrementais | Scripts legados adicionais | Continuam no código compartilhado e não foram todos separados por perfil. |

## Autenticação e seleção do módulo

O loader usa mapa estático com nomes de perfil permitidos, não compõe caminhos de import com input livre. No clique do login, identifica o caso de totem pelo padrão/código legado e staff por telefone + nome de login consultando arrays globais ou Firestore quando disponível; depois carrega o módulo e repassa o evento ao fluxo legado. Totem e módulos operacionais continuam sujeitos à autenticação do código original. Um caminho de loader não é uma autorização; permissões reais seguem dependendo das regras e verificações Firebase existentes.

O fluxo foi inspecionado e testado em smoke tests de importação. Credenciais autorizadas não foram fornecidas; nenhum dos caminhos de autenticação ou permissão foi validado ponta a ponta.

## Estado e ciclo de vida

Os módulos utilizam globals, funções DOM e estado compartilhado por compatibilidade. Não há contrato comum de `mount/unmount` para todo o sistema e não foi demonstrado que cada `onSnapshot`, timer, callback ou observer é cancelado ao alternar perfis. A implementação evita baixar os três JS/CSS operacionais no início, mas isso não significa isolamento integral.

## Bridges e dados externos

As bridges `supremo-bridge-config.js`, `bridge-store-to-motoboy.js`, `bridge-store-motoboy-listener.js` e `bridge-store-to-all.js` estavam citadas mas ausentes do conjunto recebido. Após esclarecimento e autorização da proprietária, as referências abandonadas foram removidas, sem stubs substitutos. Integração de candidatura/sincronização externa do motoboy associada a essas bridges fica fora do pacote.

## Evidência e cobertura

O relatório `relatorio-testes.md` registra a rede observada no Chromium local: o bootstrap não requisita os três módulos operacionais, Chart.js nem Leaflet; imports individuais solicitam somente o módulo operacional acionado e seu CSS próprio (quando existe); a rota relativa foi testada sob subdiretório simulado. Nenhum teste Firebase real, deploy GitHub Pages público ou validação de escrita/listeners foi executado.

## Lacunas em relação à arquitetura desejada

- HTML/CSS/JS de cliente e administrador não estão integralmente separados.
- Runtime comum ainda concentra centenas de KB de código que continua a carregar no início.
- Scripts auxiliares de chat, Pix, marketing e outros continuam compartilhados.
- Não há ciclo de vida uniforme nem prova de ausência de listeners duplicados.
- Não há teste autenticado com backend/dados autorizados.

Essas lacunas são explícitas; o pacote não deve ser considerado uma implementação integral de todos os critérios da especificação.
