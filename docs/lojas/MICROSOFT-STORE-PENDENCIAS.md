# App de PC na Microsoft Store — o que falta (2026-11-11)

Base: RFC-024 e RFC-027. O código do app de PC está na branch `claude/app-pc-microsoft-store-rfc-749f79` (commits
`df60278` e `e8a5fd8`, ainda sem push). O pacote MSIX já é gerado e o `.exe` empacotado foi testado: abre, liga a
licença, aplica a CSP e nega permissões. Este documento separa o que depende de decisão/conta (Parte 1) do trabalho
técnico (Parte 2).

---

## Parte 1 — Burocracia (para o tech lead)

Cada item traz uma **sugestão** para acelerar a decisão.

| # | Item | O que é preciso | Sugestão |
|---|---|---|---|
| 1 | **Conta no Partner Center** | Conta de desenvolvedor da Microsoft. Pessoa física é grátis desde set/2025 (documento oficial + selfie). Empresa custa ~US$ 99 e passa por verificação da empresa. | **Empresa**, se já existe CNPJ: o nome do editor aparece na página da loja, e uma conta individual mostraria o nome da pessoa. Se a pressa for maior, começar como individual (dá para transferir o app depois, mas dá trabalho). |
| 2 | **Reservar o nome "Pulse Player"** | Reserva no Partner Center; o nome pode já estar em uso (na Play, `com.pulseplayer.app` já era de outro). | Reservar **hoje**, antes de qualquer outra etapa. Plano B já combinado: "Pulse Player TV" ou "Player Pulse" (igual à Play). |
| 3 | **Identidade do pacote** | Depois da reserva, em *Gerenciamento de produto → Identidade do produto*: `Package/Identity/Name`, `Publisher` (`CN=...`) e `PublisherDisplayName`. | Mandar os 3 valores para o time técnico; entram no `desktop/electron-builder.json` (hoje com valores `PROVISORIO`). |
| 4 | **Pagamento dentro do app** | A Store permite que apps que não são jogos usem pagamento próprio (Pix/cartão do site), marcando isso no Partner Center (política 10.8.2.7). Hoje o build de PC segue a regra da Play: sem preço no app. | **Manter sem preço na 1ª versão** (aprovação mais simples, mesmo texto da Play). Avaliar liberar o pagamento do site numa 2ª versão, já com o app aprovado. |
| 5 | **Riscos de política de conteúdo** | Revisores olham com cuidado apps que tocam listas de terceiros (pirataria). | Mesma postura da Play: player neutro, nenhum conteúdo fornecido, sem marcas de terceiros. Preencher as **Notas para certificação** com o passo a passo da **lista de demonstração** ("Experimentar com vídeos de demonstração"), para o revisor testar sem lista própria. |
| 6 | **Ficha da loja** | Descrição, capturas, ícone da ficha, categoria, contato de suporte, política de privacidade. | Reaproveitar os textos da Play (`docs/lojas/PUBLICACAO.md`). Política: `https://pulseplayer.com.br/privacidade` (já no ar). Categoria: **Foto e vídeo**. Capturas: o time técnico gera da janela do PC (Parte 2, item 7). |
| 7 | **Classificação etária (IARC)** | Questionário dentro do Partner Center. | Mesmas respostas usadas na Google Play. |
| 8 | **Mercados e preço** | Onde o app aparece e quanto custa. | **Grátis**, só **Brasil** e **pt-BR** na 1ª versão (é onde há ativação, suporte e Pix). |
| 9 | **Capacidade `runFullTrust`** | Todo app Electron pede; a Store pede justificativa. | Texto pronto: "Aplicativo desktop empacotado (Electron); precisa de acesso à rede para reproduzir as listas do próprio usuário." |
| 10 | **Envio** | Subir o `.appx` gerado pelo CI e mandar para certificação. | Só depois da Parte 2, itens 1 a 3. |

**Cuidado ao repassar prints:** capturas de tela de teste podem mostrar usuário e senha de lista. Não anexar esses
prints em e-mail, chamado ou ficha da loja.

---

## Parte 2 — Técnico (o que nós fazemos)

### Teste do app instalado no PC (2026-11-11)
Feito pelo Eduardo (pacote instalado pelo Modo de Desenvolvedor) e pelo Claude (depuração remota no pacote instalado e
numa segunda cópia com perfil zerado, para testar o primeiro acesso), na janela padrão 1280×720 e na mínima 960×540.

**Funcionou:**
- Pacote instalado abre com o nome e o ícone do Pulse; licença ligada ("Teste grátis até 18/11/2026").
- **Código do aparelho estável** (`CK432AE7` antes e depois de fechar e abrir o pacote): a leitura do `MachineGuid`
  funciona instalada.
- Termos → login → lista de demonstração → perfis → Início; filme (MP4) e canal ao vivo (HLS, `blob:`, 1920×1080)
  tocam **com áudio**; Esc fecha o player e volta; "Continuar assistindo" aparece.
- Busca com clique no campo e teclado físico ("aula" → 2 resultados).
- Janela mínima 960×540 sem rolagem lateral; "Sair do app" fecha a janela.
- Nenhum erro no console em todo o percurso.

**Problemas encontrados (a corrigir antes do envio):**

| # | Problema | Onde | Correção proposta |
|---|---|---|---|
| T1 | **Dicas de TV no PC**: "Navegue com as setas e pressione OK…", "Dica: no app de controle remoto da sua TV…", "Sem digitar no controle", "aperte OK no campo para abrir o teclado do aparelho" | `Login.vue:132` e `:169`, `ListManagerModal.vue:379`, `PairPanel.vue:94`, `SearchScreen.vue:332` | Esconder com `isDesktopApp()` (como já é feito no celular com `isPhone()`); no `PairPanel`, texto sem "controle" |
| T2 | **Campos travados para quem usa só o teclado**: o campo fica `readonly` até apertar Enter (padrão da TV para não abrir o teclado do aparelho). No PC, chegar no campo com Tab/setas e digitar não escreve nada; só funciona clicando | `Login.vue:148/183/201`, `SearchScreen.vue:324`, campos do `ListManagerModal` | No PC, liberar a edição ao focar (um ponto só, no `spatialNavigation.js`, quando `isDesktopApp()`) |
| T3 | **Política de privacidade e site de envio da lista escondidos no PC**: os links externos só aparecem no celular ("a TV não tem navegador"), mas o PC tem | `AccountScreen.vue:24-28` | Mostrar também quando `isDesktopApp()`; o `openExternal` já abre no navegador do sistema pelo `main.cjs` |
| T4 | **Termos de uso cortados na janela padrão**: o botão "Aceitar" (com o foco) fica 28 px abaixo da borda e não rola sozinho; quem usa teclado aperta Enter sem ver o botão | `FTUE.vue` (`focus({ preventScroll: true })`) | Rolar o botão para a vista ao focar (ou reduzir o bloco de privacidade para caber em 720 px) |
| T5 | Endereço do pareamento quebra no meio da palavra ao lado do QR ("pulse-pair.puls / eplayer.worker…") | `PairPanel.vue` | Quebra em pontos naturais ou fonte menor no PC (cosmético) |
| T6 | Teclado virtual a–z na Busca aparece no PC, onde há teclado físico | `SearchScreen.vue` | Esconder no PC junto com o T1 (cosmético) |

**Corrigidos em 2026-11-11 (com testes):**
- **Lista real não abria no PC (525, 522 ou 15 s sem resposta)** — causa raiz: domínios na Cloudflare publicam um
  registro DNS do tipo HTTPS, e o Chromium do Electron troca `http://` por `https://` sozinho ao vê-lo (RFC 9460). O
  painel não tem https, então toda chamada falhava; o APK e as TVs não fazem essa troca. Correção:
  `app.commandLine.appendSwitch('disable-features', 'UseDnsHttpsSvcb')` no `desktop/main.cjs`. Verificado com a lista
  real: login, catálogo e canal ao vivo tocando.
- T1 (dicas de TV escondidas com `desktop:hidden` e `html.is-desktop`), T2 (no PC a primeira letra libera o campo),
  T3 (privacidade e site na Conta do PC), T4 (Aceitar cabe inteiro na janela de 720 px), T5 (endereço do pareamento
  quebra só depois de `.` e `/`), T6 (Busca no PC sem teclado a–z, campo já pronto para digitar).
- **Erro passageiro da Cloudflare (520–524)**: o app repete a chamada uma vez, 1,5 s depois, antes de mostrar o erro
  (`xtreamApi.js`). O tempo esgotado agora diz "O servidor da sua lista não respondeu… instabilidade do provedor",
  em vez de mandar conferir a internet.

**Travamento ao pular para o meio de um filme** (investigado em 2026-11-11, com a lista real, filmes MP4 de 1,7 e
2,8 GB):
- Pulo único para 50% e 10 pulos seguidos de +10 s (como segurar a seta): o servidor atende cada pulo em 0,2–0,3 s
  (`206` com o trecho certo), o vídeo volta a tocar em ~1,5 s e segue liso; 4 quadros perdidos em 4.162. O servidor
  entrega 34 Mbps, 13× o bitrate do filme. O ponto de retomada do player também acompanha o pulo (teste novo em
  `useVideoEngine.stall.test.js`).
- **Causa mais provável: a conta da lista aceita só 1 conexão** ("Conexões: máx. 1" no canal de teste). Durante os
  testes, a cópia de teste do app tocava vídeo ao mesmo tempo que o app instalado; com 1 conexão, o servidor divide
  ou derruba as duas e o vídeo trava. Se voltar a acontecer com **só um aparelho** usando a lista, abrir o app com
  depuração e gravar os eventos do vídeo (roteiro usado: pulo + eventos + rede).
- O Chromium só baixa ~10 s à frente em vídeo direto (MP4); é o comportamento normal dele e não causou paradas.

**Não deu para verificar daqui:** F11 (o teclado sintético da depuração não passa pelo `before-input-event`; teste à
mão) e o link de privacidade abrindo no navegador (o botão aparece; abrir mexeria no navegador do Eduardo).

### Antes de enviar
1. ~~Corrigir T1 a T6~~ (feito).
2. **Windows App Certification Kit (WACK)** sobre o `.appx` (`appcert.exe`, já instalado com o SDK). Corrigir o que
   ele apontar.
3. **Push da branch e primeira rodada do CI** `build-desktop.yml` (gera o `.appx` oficial). Aguarda liberação.
4. ~~Identidade do pacote~~: feito em 2026-11-11 (valores do Partner Center no `desktop/electron-builder.json`, com teste de guarda). Falta alinhar o nome: o produto foi reservado como "Pulse Play" e o manifesto diz "Pulse Player".

### Achados no teste de hoje
5. ~~Erro ao adicionar lista (525/timeout)~~: causa raiz e correções na seção de teste acima.
6. **Textos de TV no PC**: virou o T1 da tabela acima (com todos os lugares).
7. **Capturas da janela de PC** para a ficha (1920×1080), geradas com a lista de demonstração: login, início, filmes,
   detalhes, player.

### Depois da 1ª versão
8. **Som em E-AC3/AC3**: o Chromium do Electron não decodifica; vídeos com esse áudio tocam mudos. Medir com listas
   reais quantos canais são afetados antes de decidir por um player nativo (fora do escopo da RFC-027).
9. **Pagamento no app de PC** se a Parte 1, item 4, for liberada numa 2ª versão.
10. Atualizar o status da RFC-027 e o `docs/PLANO.md` quando o app for aprovado.
