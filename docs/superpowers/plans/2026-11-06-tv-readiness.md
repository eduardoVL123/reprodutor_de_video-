# Preparação do Pulse Player para lojas de TV

Plano aprovado no chat em 2026-11-06. Execução iniciada na branch `fix/tv-compat-lifecycle`.

**Objetivo**

Levar a base atual às lojas de Android TV, Samsung e LG com navegação, reprodução e instalação verificáveis.
Fire OS entra após a base principal. Vega e Roku têm etapas de port próprias.

**Arquitetura**

Preservar Vue 3, Pinia, Tailwind, o motor HTMLVideoElement/hls.js e os serviços existentes. Corrigir problemas
comuns primeiro, depois fechar o pacote e o checklist de cada plataforma. A aceitação do plano no chat é a especificação.

**Restrições globais**

- Piso declarado de Chromium 63, Samsung Tizen 5.0 e LG webOS 5. Preservar o celular e o Picture-in-Picture.
- Interativos com foco visível, IDs únicos, D-pad, OK e Voltar. Respeitar as margens seguras e tokens do projeto.
- Sem novo import dinâmico, dependência, troca de framework ou reescrita de player nesta primeira etapa.
- Sem aparelhos físicos disponíveis neste momento. Resultados de simuladores serão identificados como tais.
- Publicação, novos APK/AAB, commits e push terão autorização específica. A aprovação anterior era da release 2.2.

**Pontos de revisão**

- Ausência de globalThis, Object.fromEntries e Array.prototype.flatMap nos motores antigos.
- Web Crypto disponível sem globalThis deve continuar validando assinaturas e protegendo o PIN.
- Home durante buffer, importação HLS ou reconexão não pode iniciar reprodução oculta.
- Voltar ao aplicativo preserva o item e permite Play explícito, sem retomada involuntária.
- O comportamento de celular, PiP, troca de canal, progresso e recuperação de rede precisa continuar funcionando.

## Etapa 1 — correções da base compartilhada

### Tarefa 1 — JavaScript compatível com os motores antigos

Arquivos envolvidos: `src/views/Dashboard.vue`, `src/utils/seriesPlaylist.js`, `src/stores/authStore.js`,
`src/stores/licenseStore.js`, `src/stores/parentalStore.js`, `src/services/licenseSignature.js` e testes relacionados.

- [x] Criar regressões para histórico/fila, episódios e remoção de lista sem as APIs ES2019 identificadas.
- [x] Criar regressões para consulta de licença, assinatura e PIN sem globalThis, com Web Crypto ainda presente.
- [x] Observar as falhas antes da correção.
- [x] Reutilizar o acesso a crypto já compatível com o projeto e substituir as chamadas incompatíveis por ES2017.
- [x] Executar os testes direcionados e verificar o bundle para as APIs removidas.

### Tarefa 2 — partida e recuperação do player em segundo plano

Arquivos envolvidos: `src/composables/useVideoEngine.js`, `src/components/VideoPlayerOverlay.vue`,
`tests/useVideoEngine.hls.test.js`, `tests/useVideoEngine.stall.test.js` e `tests/videoPlayerOverlay.test.js`.

- [x] Reproduzir Home durante o buffer inicial e durante uma reconexão, antes de editar a implementação.
- [x] Controlar a permissão de reprodução no motor, inclusive callbacks e timers já agendados.
- [x] Ligar esse controle aos eventos da plataforma e ao Play explícito, preservando o PiP do celular.
- [x] Garantir troca de item e retorno ao app sem reprodução oculta, e verificar limpeza no fechamento.
- [x] Rodar regressões, suíte completa, lint, build web e preparação Tizen/webOS.

Critério de conclusão da etapa: falhas reproduzidas e corrigidas, verificações verdes e revisão independente.
Isso habilita o laboratório, sem declarar homologação física.

## Etapa 2 — laboratório no computador

- [x] Inventariar virtualização, SDKs e espaço disponíveis antes de instalar ferramentas.
- [x] Configurar Android TV Emulator e instalar um pacote de teste da versão com as correções.
- [ ] Configurar Tizen Emulator e webOS Simulator nas versões disponíveis.
- [ ] Executar entrada, demonstração, lista própria, busca, Séries, PIN, teclado e navegação sem mouse.
- [ ] Conferir 720p/1080p/4K, foco, IDs duplicados e listas grandes. Registrar modelo/versão e evidências.

## Etapa 3 — Android TV / Google TV

- [ ] Executar o checklist TV da Google, incluindo D-pad, Home/Voltar, rede, áudio e reprodução prolongada.
- [ ] Conseguir testador com aparelho real, validar atualização sem perder dados e produzir capturas de TV.
- [ ] Gerar novo AAB apenas quando solicitado, com versão incrementada e configuração de loja verificada.

## Etapa 4 — Samsung e LG

- [ ] Unificar a identificação de versão de TV e configurar os endereços de produção e demonstração no build.
- [ ] Samsung: conta/perfil de certificado, package ID definitivo, WGT assinado, instalação e pré-teste da loja.
- [ ] Verificar disponibilidade do Samsung Remote Test Lab para testes em TVs reais remotas.
- [ ] LG: CLI oficial, IPK, integração de saída por versão do webOS, Magic Remote e App Self Checklist.
- [ ] Conseguir teste físico LG. O áudio/vídeo do simulador difere do aparelho real.
- [ ] Preparar cenários de uso, credenciais para avaliar Séries, capturas, privacidade e cobrança por loja.

## Etapa 5 — Fire TV

- [ ] Homologar o APK em Fire OS, incluindo ausência de serviços Google e controle remoto Amazon.
- [ ] Conferir as regras de distribuição e cobrança da Amazon antes da submissão.
- [ ] Vega OS: avaliar um port WebView e as integrações nativas necessárias, em tarefa separada.

## Etapa 6 — Roku

- [ ] Validar o enquadramento de um player de listas e o modelo de ativação/cobrança com os critérios Roku.
- [ ] Criar uma prova em SceneGraph/BrightScript para reproduzir um vídeo e consultar o serviço de licença.
- [ ] Planejar catálogo, navegação, autenticação, pagamentos aplicáveis e identidade do aparelho.
- [ ] Testar em modelos reais e executar Static Analysis/App Behavior Analysis antes da submissão.

## Fontes oficiais consultadas

- [Google — qualidade de apps de TV](https://developer.android.com/docs/quality-guidelines/tv-app-quality)
- [Samsung — checklist de publicação](https://developer.samsung.com/tv-seller-office/checklists-for-distribution/launch-checklist.html)
- [Samsung — motores web](https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html)
- [Samsung — laboratório remoto](https://developer.samsung.com/remote-test-lab)
- [LG — aprovação e documentos](https://webostv.developer.lge.com/distribute/app-approval-process)
- [LG — limitações do simulador](https://webostv.developer.lge.com/develop/tools/simulator-introduction)
- [Amazon — port Fire OS para Vega](https://developer.amazon.com/docs/adbt/port-fire-os-app-to-vega)
- [Roku — desenvolvimento](https://developer.roku.com/dev/docs/getting-started)
- [Roku — certificação](https://developer.roku.com/dev/docs/certification)

## Registro da execução

- Base inicial `cd2dbd1`. Apenas `.claude/` e `AGENTS.md` estavam locais e não rastreados.
- Decisão de execução — usar branch dedicada no checkout atual para aproveitar dependências e ferramentas já
  configuradas. A primeira etapa envolve o código compartilhado e seus testes, sem instalações de SDK nesta rodada.
- Verificação anterior à execução — 98 testes TV/player passaram; os comandos Tizen/webOS prepararam diretórios,
  sem produzir WGT/IPK. A suíte geral da release 2.2 passou com 1.103 testes no CI.
- Compatibilidade — regressões falharam por flatMap ausente, acesso a globalThis e perda de exigência da assinatura.
  A guarda do bundle falhou por Object.fromEntries. Os casos foram corrigidos usando loops ES2017 e o objeto
  global crypto, já empregado por `src/services/crypto.js`. O fallback de PIN sem Web Crypto conserva a regra existente.
- Ambiente de teste — retirar globalThis do runner afetava o próprio Vitest. A regressão usa uma VM com o fonte
  real dos módulos, imports ligados às dependências do teste e env equivalente ao build. Uma resposta ECDSA válida
  é aceita e sua adulteração é rejeitada nesse ambiente.
- Player — `setPlaybackAllowed(boolean)` centraliza a autorização de partidas automáticas e watchdog. A suspensão
  conserva a mídia carregada, pausa o elemento e bloqueia callbacks de play; o retorno normal espera Play explícito.
  O tráfego de carregamento já iniciado pode continuar enquanto pausado.
- Revisão independente — identificou perda do estado de background ao fechar PiP. A regressão reproduziu a ordem
  background → PiP encerrado. Corrigido para registrar background mesmo em PiP e pausar ao fechar se continuar fora
  da tela. Testadas também a ordem inversa e a volta à tela do aplicativo. A revisão final não apontou outros problemas acionáveis.
- Testes direcionados finais — 59 testes passaram em `tvLegacyRuntime`, `useVideoEngine.stall`, `useVideoEngine.hls`
  e `videoPlayerOverlay`. A suíte completa final passou com **1.117 testes em 92 arquivos**, exit 0.
  Comandos PowerShell: `npm test -- --maxWorkers=2`, `npm run lint`, `npm run build:tizen` e `npm run build:webos`.
  Lint e os dois builds passaram, exit 0. Os builds continuam sendo pastas de preparação, com os avisos conhecidos
  de import.meta/IIFE e bundle acima de 500 kB.
- Laboratório — SDK Android instalado com build-tools 35.0.0 e platform-tools 37.0.1. Nenhuma imagem de sistema
  ou emulador Android foi encontrada nos pacotes instalados; Tizen e ares-package não estão no PATH.
  O disco C tinha cerca de 7,5 GB livres; D tinha 614,6 GB e F tinha 562,6 GB. Usar um disco com folga para os SDKs.
  O processador Intel Core i5-8400 suporta virtualização, mas o Windows retornou VirtualizationFirmwareEnabled=false
  e HypervisorPresent=false.
  Confirmar/habilitar a virtualização no firmware antes dos emuladores que a exigem. Isso demanda ação no computador
  durante a inicialização; o código e os testes automatizados desta etapa já podem ser usados.
- Laboratório após a alteração na BIOS — o Windows passou a detectar HypervisorPresent=true. A verificação
  `D:/Android/sdk/emulator/emulator.exe -accel-check` retornou exit 0 e
  `WHPX(10.0.26200) is installed and usable.` Não foi necessário alterar componentes do Windows.
  O computador tem 8 GB de RAM. O SDK de laboratório fica em `D:/Android/sdk`, separado do SDK de build existente,
  pois o C: estava com apenas 5,7 GB livres. A imagem selecionada é Android TV API 36 x86_64, revisão 4.
- Android TV — instalado Emulator 37.2.13 e criado `Pulse_TV_API36` em `D:/Android/avd`, com tela 1280x720.
  Execução de teste com 1.536 MB de RAM, dois núcleos, renderização por software, sem janela e sem áudio.
  O primeiro boot terminou em 119 segundos; `sys.boot_completed=1` e recursos `television`/`leanback` confirmados.
  `adb -s emulator-5560 install -r C:/dev/android/release-2.2-2026-11-06/pulse-player-2.2-release.apk`
  retornou `Success`. A abertura pela categoria LEANBACK_LAUNCHER retornou `Status: ok`, versão 2.2/code 5.
  Trata-se da release existente: as correções locais da etapa 1 ainda não foram empacotadas neste laboratório.
  Captura: `C:/dev/android/pulse-tv-lab.png`. Em 720p, o rodapé da tela de primeiro acesso ficou fora da área visível;
  as capturas após D-pad Baixo e OK permaneceram iguais. Investigar foco/rolagem antes de aprovar navegação.
  Não houve teste de reprodução, áudio ou homologação física. O emulador foi encerrado após a verificação para liberar RAM.

### Reabrir o laboratório Android TV

PowerShell (abre a janela da TV; o APK 2.2 já está instalado):

```powershell
$env:ANDROID_HOME = 'D:/Android/sdk'
$env:ANDROID_AVD_HOME = 'D:/Android/avd'
& D:/Android/sdk/emulator/emulator.exe -avd Pulse_TV_API36 -port 5560 -memory 1536 -cores 2 -gpu software -no-snapshot
```

Para encerrar pela CLI: `& D:/Android/sdk/platform-tools/adb.exe -s emulator-5560 emu kill`.

### Ajuste dos controles do laboratório

- O perfil estava com `hw.keyboard=no`, 2.048 MB de RAM e três núcleos. Habilitado `hw.keyboard=yes`,
  reduzido para 1.536 MB e dois núcleos no próprio `config.ini`, preservando os dados do aparelho virtual.
  Backup: `D:/Android/avd/Pulse_TV_API36.config-before-input-fix.ini`.
- Reiniciado em janela visível com `-gpu software -no-snapshot -no-boot-anim`, mantendo áudio habilitado.
- Verificação: Android reconhece teclado integrado com fontes KEYBOARD/DPAD. O controle virtual moveu o foco
  no launcher; a seta Direita do teclado mudou o foco de Details para Dismiss. A abertura do Pulse Player
  retornou `Status: ok`, e foram observadas as telas de envio de lista e de perfis no aplicativo.
- Mantido aberto para teste do usuário, com Directional pad disponível nos controles estendidos.
  A máquina segue com pouca folga de RAM; reprodução e áudio ainda precisam de validação separada.

### Reprodução — endereço efetivo após fallback de protocolo

- As falhas de reprodução da lista de teste coincidiram com erros TLS `net_error -107` no processo do app.
  Uma consulta sem credenciais confirmou HTTP 200 na porta do servidor e falha de handshake em HTTPS.
- Causa no código: `apiRequest` conseguia autenticar por HTTP, mas retornava `resolvedUrl: null` quando não havia
  outro redirecionamento. A sessão mantinha a base HTTPS original, que chegava à montagem de URLs dos vídeos.
- Correção em `src/services/xtreamApi.js`: conservar `result.resolvedUrl || httpBase` no fallback já existente.
  Nenhum fallback novo por erro de codec foi introduzido. Continua preservando HTTPS funcional e não repetindo
  credenciais por HTTP quando a resposta HTTPS é 4xx.
- Regressões: duas asserções falharam antes da correção (`resolvedUrl` era null). Depois, os 28 testes em
  `xtreamApi.test.js`, `streamUrl.test.js` e `authStore.test.js` passaram com
  `npx vitest run tests/xtreamApi.test.js tests/streamUrl.test.js tests/authStore.test.js --maxWorkers=2`.
  `npm run lint` e `git diff --check` passaram. Sessões existentes precisam selecionar novamente a lista,
  refazendo autenticação; apagar dados não é necessário.
- Validação Android local — `npm run build`, `npx cap sync android` e `assembleDebug` passaram
  (Gradle 8.14.3, 153 tarefas). Usado init script externo `C:/dev/android/tv-lab.init.gradle` para gerar
  o pacote separado `com.pulseplayer.app.tvlab`, versão `2.2-tv-lab`, nome `Pulse Player · Teste TV`.
  APK: `C:/dev/android/pulse-player-tv-lab.apk` (6.819.457 bytes). É um build de laboratório com assinatura debug.
  A configuração Capacitor mantém assets locais, sem `server.url` de desenvolvimento.
- Instalado no `emulator-5560`: `adb install -r` retornou `Success`, e a abertura pela entrada Leanback
  retornou `Status: ok`. Confirmada a coexistência dos pacotes original e de laboratório. O original preserva
  listas e perfis. O laboratório abriu no primeiro acesso, aguardando o usuário aceitar os termos antes do
  teste real de reprodução; nenhum sucesso de áudio/vídeo foi declarado a partir dos testes unitários.
- Reteste no emulador após o aceite feito pelo usuário e envio de uma lista à instalação de laboratório:
  filme reproduziu com imagem, contador observado em 00:49, 01:33 e histórico em 02:01; canal HD de programação
  contínua também exibiu vídeo; episódio T1:E1 abriu com duração de 55:39 e passou da tela inicial preta para
  cenas do episódio. Capturas locais em `C:/dev/android/pulse-video-progress.png`, `pulse-live-check.png` e
  `pulse-episode-progress.png`; não incluir essas imagens ou dados da lista no Git.
- Limites observados: o canal de diagnóstico da lista não enviou imagem e expirou após cerca de 27 segundos.
  Houve HTTP 522 em uma consulta de catálogo e timeout de 15 segundos ao buscar episódios; a consulta de
  episódios respondeu na primeira repetição e permitiu reproduzir. Não confundir essas respostas transitórias
  com validação de todos os canais. Áudio audível, teste prolongado e aparelho físico continuam pendentes.

### Menu lateral na Android TV

- Diagnóstico no aparelho virtual: PackageManager anuncia `leanback`/`television` e também touchscreen.
  O WebView informou Android/Mobile, `navigator.maxTouchPoints=5` e classe `is-phone`. A detecção baseada apenas
  em toque escolhia o layout de celular e, por consequência, a barra inferior em vez do menu lateral existente.
- Correção: `MainActivity.load()` consulta `OrientationPlugin.isTv(this)` antes de iniciar a bridge/JavaScript
  e acrescenta `PulsePlayerTV` ao User-Agent somente em TV. `isPhone()` respeita esse marcador antes do teste de
  toque. O menu lateral existente e os componentes do celular permanecem com suas responsabilidades atuais.
- Duas regressões falharam antes da alteração: TV identificada como celular e classe `is-phone` aplicada.
  Depois, `npx vitest run tests/tvCompat.test.js tests/bottomNav.test.js tests/androidPip.test.js --maxWorkers=2`
  passou com 35 testes; `npm run lint` passou. Recompilar e atualizar o mesmo pacote `.tvlab` para validar na TV
  sem apagar a lista enviada pelo usuário.
- Rebuild local passou em `npm run build`, `npx cap sync android` e `assembleDebug` com o mesmo init script
  de laboratório. `MainActivity.java` foi recompilada sem erro (há aviso de API deprecated). APK de laboratório
  atualizado no mesmo caminho, com 7.222.205 bytes; assinatura e pacote `.tvlab` mantidos para permitir atualização.
- Verificação após `adb install -r`: `Success`, atividade Leanback `Status: ok`. O WebView passou a informar
  `PulsePlayerTV`, conservando cinco pontos de toque; classe `is-phone` ausente, menu lateral presente e barra
  inferior ausente. Confirmado visualmente o menu original à esquerda e foco pelo D-pad. Lista, perfis e histórico
  preservados. Retomada de episódio verificada em 537,6 segundos, `readyState=4`, `paused=false`, `error=null`.
  Retornado ao início com foco no menu lateral para o usuário conferir. Captura local:
  `C:/dev/android/pulse-tv-sidebar-final.png` (não versionar imagens/conteúdo da lista).

### Rodada de 2026-11-07 — demonstração, fornecedor e foco

- Checkout `fix/tv-compat-lifecycle`, com as alterações anteriores preservadas. Mesmo AVD/API 36,
  serial `emulator-5560`, pacote `com.pulseplayer.app.tvlab`; nenhum dado apagado. A demonstração pública
  foi acrescentada pelo modal de listas, sem remover a lista original. Não houve commit, push ou release.
- Demonstração testada pelo **player do aplicativo**, não por elemento de vídeo avulso: MP4 de boas-vindas
  avançou de 0,10 a 9,01 s, 216 quadros, 1280×720, `readyState=4`, `paused=false`, sem erro de mídia.
  O fluxo Busca → resultado → detalhes → Assistir também abriu um MP4 (`readyState=4`).
- Os dois canais HLS públicos reproduziram usando MediaSource (`blob:`). No primeiro, 5,86 s/256 quadros;
  no segundo, 12,64 s/288 quadros e depois 117,18 s. Isso confirma abertura e avanço, não fluidez homologada.
- Home pausou o HLS e o retorno manteve o mesmo tempo. Foi reproduzido um defeito de foco: o evento pause
  revela o OSD, mas o botão anteriormente oculto já saiu do DOM e o foco fica no body. O interceptador só
  restaurava foco quando o OSD estava oculto. O primeiro OK não fazia nada; uma seta podia selecionar Fechar.
  A condição agora também recupera foco fora do player **quando o OSD existe**, preservando erro/cast/PiP.
  Regressão falhou com foco vazio antes do fix. No APK atualizado: retorno pausado em 14,172335 s;
  primeiro OK focou `osd-play-pause`, segundo OK deixou `paused=false`, com player ainda aberto.
- Perda de rede: Wi-Fi/modo avião do Android não demonstraram corte completo da rede virtual; ambos foram
  restaurados. Teste efetivo via CDP no WebView manteve `navigator.onLine=false` por 60 s, com duas falhas de
  carregamento. Havia buffer, portanto não houve esgotamento completo nem tela de erro. Após restaurar a
  rede, `online=true`; em 15 s, tempo 41,95 s, `readyState=4`, `paused=false`, buffer de 79,96 para 110,00 s.
  Falta testar desconexão mais longa, esgotamento do buffer e recuperação em hardware real.
- Lista do usuário: **duas tentativas** de alternar para a lista salva falharam com HTTP 502 (Bad Gateway)
  no `player_api.php`, durante autenticação. Catálogo e vídeos do fornecedor não puderam ser retestados nesta
  rodada. Isso comprova indisponibilidade dessa chamada, não a causa de todos os 404/código 4 anteriores.
  Não alteramos montagem de URL, protocolo, codecs, fallback `.ts` nem política de erro 404 por hipótese.
  Nenhuma URL/credencial da lista foi incluída neste registro. A lista original segue salva.
- Navegação por ADB/D-pad: entrada no perfil existente, menu lateral, Busca, grade do teclado (caracteres e
  Limpar), passagem para sugestões/resultados, detalhes e Assistir. Para a busca positiva, a consulta `aula`
  foi preenchida por evento de input após exercitar as teclas separadamente; não considerar esse preenchimento
  uma digitação completa só por controle. Séries mostrou corretamente “Esta lista não tem séries”.
- Controle parental: botão alcançado pelas setas; OK focou PIN, outro OK abriu teclado Android
  (`mInputShown=true`). Sem digitar/confirmar PIN. Voltar fecha primeiro o IME, depois edição, depois diálogo.
  Outro defeito comprovado: cancelar removia o input focado sem devolver foco à origem. `PinDialog` agora
  restaura o elemento anterior ainda conectado apenas ao cancelar; sucesso conserva a navegação do pai.
  Regressões de Voltar e Cancelar falharam antes do fix e passaram depois. Troca/criação de PIN do usuário
  não foi exercitada; cancelar a etapa remountada “Novo PIN” continua fora da cobertura desta correção.
- Layout inspecionado em 1280×720, densidade 213, viewport CSS 961×541. Marcador `PulsePlayerTV` presente,
  sem classe `is-phone`, menu lateral presente; zero IDs duplicados no início/catálogo/Séries inspecionados.
  Captura apenas da demonstração em `C:/dev/android/pulse-demo-catalog-2026-11-07.png`, fora do Git.
- Limite de performance observado: em uma amostra HLS, 1.840 de 2.486 quadros descartados; host com cerca de
  835 MB livres de 8.105 MB. Não atribuir a causa ao app apenas por essa amostra. O teste prolongado e a fluidez
  continuam pendentes em condição estável; áudio audível, celular físico, 1080p/4K e TV física não validados.
  Episódios reais dependem do fornecedor voltar. Samsung/LG ainda não iniciados nesta rodada.
- Verificação do primeiro fix: `npm test -- --maxWorkers=2` — 1.120 testes/92 arquivos; `npm run lint`,
  `npm run build`, `npx cap sync android` e Gradle `assembleDebug` passaram. Configuração pública veio das
  quatro variáveis `PULSE_DEMO_PLAYLIST_URL`, `PULSE_PAIR_BASE_URL`, `PULSE_LICENSE_BASE_URL` e
  `PULSE_LICENSE_PUBLIC_KEY`, mapeadas para `VITE_*`, sem criar `.env` versionado. Assinatura de laboratório
  conferida igual à anterior; `.tvlab`, `2.2-tv-lab`, versionCode 5. `adb install -r` retornou `Success`.

#### Pausa solicitada pelo usuário — ponto de retomada

- Processo pausado em 2026-11-07. Não iniciar nova etapa sem o próximo pedido.
- Arquivos desta rodada: `src/components/VideoPlayerOverlay.vue`, `tests/videoPlayerOverlay.test.js`,
  `src/components/PinDialog.vue`, novo `tests/pinDialog.test.js`, `docs/PLANO.md` e este registro.
  Demais alterações locais são anteriores e foram preservadas.
- Após o fix PIN, a suíte com dois workers teve 1.121 testes aprovados e um timeout de 5 s em
  `tests/tvPackage.test.js:58`. O reteste `npx vitest run tests/tvPackage.test.js tests/pinDialog.test.js
  --maxWorkers=1` passou 11/11. A repetição completa `npm test -- --maxWorkers=1` foi interrompida a pedido,
  sem falhas reportadas até então e **sem resultado final**. Não declarar a suíte final concluída.
- Lint/build após o fix PIN ainda não executados. APK local/instalado de laboratório tem 7.222.243 bytes:
  inclui o fix Home/OSD, **ainda não inclui o fix PIN**. Não houve outro rebuild ou cópia depois dele.
- Retomar: concluir suíte/lint; reconstruir laboratório com as quatro variáveis públicas, JDK/SDK/init script
  existentes; verificar assinatura/pacote e atualizar com `adb install -r`; repetir cancelamento do PIN pelo
  D-pad e confirmar foco em `catalog-parental`. Registrar resultado e encerrar esta rodada, sem ampliar escopo.
- Helpers locais fora do Git: `C:/dev/android/tv-cdp.mjs` (expressões com retorno sanitizado) e
  `C:/dev/android/tv-network-check.mjs` (teste offline já terminado; rede restaurada). CDP usa porta 9222;
  confirmar PID do `.tvlab` e refazer forward após instalar. Último PID observado 6082, não presumir estável.
  Demonstração está selecionada; lista original continua salva e falhou com 502 nas duas tentativas.

#### Retomada autorizada — 2026-11-07

- Emulador estava fechado; mantido assim durante a validação para poupar RAM.
- `npm test -- --maxWorkers=1` passou: **1.122/1.122 testes, 93/93 arquivos**, 195,27 s, exit 0.
  Inclui as duas regressões de cancelamento do PIN. O timeout da rodada anterior não se repetiu;
  nenhum limite de tempo dos testes foi alterado.
- `npm run lint`, `npm run build`, `npx cap sync android` e
  `.\gradlew.bat --init-script C:/dev/android/tv-lab.init.gradle --max-workers=1
  '-Dorg.gradle.jvmargs=-Xmx1024m' --no-daemon assembleDebug` passaram; Gradle em 1m41s.
  APK final `C:/dev/android/pulse-player-tv-lab.apk`: **7.222.277 bytes**, agora inclui ambos os fixes.
  `apksigner verify` passou, certificado igual ao anterior; pacote `.tvlab`, versão `2.2-tv-lab`, código 5.
- Mesmo AVD reaberto e APK atualizado com `adb install -r` → **Success**; abertura Leanback → **Status: ok**.
  Reteste pelo D-pad: perfil → Filmes → Controle parental → PIN → Voltar. Foco inicial `pin-input`,
  após cancelar `catalog-parental`, diálogo ausente. Repetido com teclado Android aberto
  (`mInputShown=true`): três Voltar fecharam IME/edição/diálogo, novamente foco `catalog-parental`.
  Nenhum PIN digitado ou alterado. Marcador TV presente e classe `is-phone` ausente.
- Rodada encerrada: testes, lint, build e reteste dos dois fixes concluídos. Registro de pausa acima é
  histórico e foi superado por estes resultados. Não houve commit, push, release nem build de distribuição.
  Permanecem as limitações listadas: fornecedor retornou 502, áudio/hardware físico/1080p/4K e fluidez
  prolongada sem homologação; não avançamos para Samsung/LG. App deixado no catálogo da demonstração,
  com foco no botão Controle parental e lista original preservada.
