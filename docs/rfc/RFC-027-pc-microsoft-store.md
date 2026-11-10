# RFC 0027: App de PC — do Electron rodando à Microsoft Store
- **Status:** Rascunho
- **Autor:** Eduardo
- **Data:** 2026-11-10
- **Continua:** [RFC-024](RFC-024-app-pc-electron.md) (etapas 4, 5 e 7; a 6 foi cancelada pelo dono)

## Contexto e problema
A RFC-024 entregou as etapas 1-3 (commit `2d43af4`, PR #4 na `main`):
- `desktop/main.cjs`: janela `file://`, sessão `persist:pulse`, CORS injetado + preflight 204, F11, links externos
  no navegador do sistema, `will-navigate` preso ao `file://`.
- `desktop/preload.cjs`: `window.pulseDesktop` com `platform`, `machineId()`, `exit()`.
- App: `isDesktopApp()` (`src/services/netEnv.js:27`), Sair (`src/services/platform.js:22`), ID pelo hash do
  `MachineGuid` (`src/services/deviceIdentity.js:51`), `'desktop'` no servidor de licença.
- `npm run desktop` = `vite build && electron desktop/main.cjs` (só roda local, sem pacote).

O que **não** existe ainda:
1. **Nenhum teste do lado Electron.** As regras de segurança (CORS, navegação, link externo, leitura do
   `MachineGuid`) estão dentro do `main.cjs`, que só roda com o Electron. Uma regressão ali (ex.: liberar
   `javascript:` no `openExternal`) passa despercebida.
2. **CSP do build de desktop** (etapa 4 da RFC-024) não foi feita.
3. **Empacotamento** (etapa 5): sem `electron-builder`, sem `"main"` no `package.json`, sem ícones da Store, sem CI.
4. **Versão:** `package.json` está em `1.2.0` e o Android em `2.4.0` (código 8). O MSIX usa a versão do
   `package.json` e a Store exige versão sempre maior a cada envio.
5. **Store** (etapa 7): conta no Partner Center, ficha, envio. Depende do dono.

## Objetivos / Não-objetivos
**Objetivos**
- Regras do `main.cjs` em módulo puro, testado no Vitest (TDD).
- CSP só no build de desktop, testada.
- `.appx`/MSIX gerado por `npm run desktop:build` e pelo CI em `windows-latest`.
- Uma única versão do app para Android e PC.
- Roteiro de envio à Store (`docs/lojas/MICROSOFT-STORE.md`).

**Não-objetivos**
- Instalador NSIS, `electron-updater`, certificado (cancelados pelo dono em 2026-11-03).
- macOS/Linux; player nativo para E-AC3/AC3.
- Tela cheia por duplo clique no player e `onBackground` (pedidos da RFC-024 sem uso hoje: F11 já resolve).

## Proposta

### 1. `desktop/rules.cjs` — regras puras (sem `require('electron')`)
| Função | Faz | Usada em |
|---|---|---|
| `withCors(responseHeaders, method)` | Tira `Access-Control-*` vindos do servidor, põe os nossos; devolve `{ responseHeaders, statusLine? }` (204 no `OPTIONS`) | `allowCors` |
| `isAppUrl(url)` | `true` só para `file://` | `will-navigate` |
| `externalUrl(url)` | Devolve a URL se for `http(s)`, senão `null` (bloqueia `javascript:`, `file:`, `smb:` etc.) | `openOutside` |
| `parseMachineGuid(stdout)` | Extrai o GUID da saída do `reg query`; `''` se não achar | `machineGuid` |

`main.cjs` passa a só ligar essas funções aos eventos do Electron. Teste: `tests/desktopRules.test.js`
(`createRequire` carrega o `.cjs`).

### 2. CSP do build de desktop
Plugin Vite `desktopCsp()` em `scripts/desktop-csp.mjs`: com `VITE_DESKTOP_BUILD=1`, `transformIndexHtml` põe no
`<head>`:
```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src *; media-src * blob:;
img-src * data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'
```
`'unsafe-inline'` só em estilo (o `<style>` do `index.html` e os `:style` do Vue). Sem a variável, o HTML não muda
(TVs, APK e `npm run dev` intactos). Teste: `tests/desktopCsp.test.js`.

### 3. Empacotamento
- `package.json`: `"main": "desktop/main.cjs"`, `"version"` igual ao `versionName` do Android; scripts
  `desktop:build` = `vite build && electron-builder --win appx --config desktop/electron-builder.json`, com
  `VITE_LICENSE_STORE_BUILD=1` e `VITE_DESKTOP_BUILD=1` (no CI, pelo `env:` do job).
- `desktop/electron-builder.json` (JSON para o teste ler sem parser de YAML):
  - `appId: com.pulseplayer.app`, `productName: Pulse Player`, `directories.output: release`,
    `directories.buildResources: desktop/build`.
  - `files`: só `dist/**`, `desktop/*.cjs`, `package.json`.
  - `win.target: [{ target: appx, arch: [x64] }]` — nada de `nsis`, nada de `publish`.
  - `appx`: `identityName`, `publisher`, `publisherDisplayName` do Partner Center (ver perguntas em aberto);
    `applicationId: PulsePlayer`, `backgroundColor: #0B0F0C`, `languages: [pt-BR]`.
- Ícones: `scripts/make-tv-icons.mjs` ganha `desktop/build/appx/StoreLogo.png` (50), `Square44x44Logo.png` (44),
  `Square150x150Logo.png` (150), `Wide310x150Logo.png` (310×150). Mesmo desenho dos outros ícones.
- `electron-builder` entra como devDependency. `release/` vai para o `.gitignore`.
- Teste `tests/desktopPackage.test.js` (guarda): alvo único `appx` x64; sem `nsis`/`publish`; `files` não inclui
  `src/`, `server/`, `.env`; versão do `package.json` = `versionName` do `android/app/build.gradle`; ícones da Store
  estão no `make-tv-icons.mjs`.

### 4. CI — `.github/workflows/build-desktop.yml`
`windows-latest`, `workflow_dispatch`, push e PRs que tocam `desktop/**`/`package*.json`: `npm ci` → `desktop:build`
com as duas variáveis (e as `vars.PULSE_*` do build da Play) → `actions/upload-artifact` do `release/*.appx`. Lint e
testes já rodam no `build-apk.yml`. Permissões só leitura. Sem segredo: a Store assina o pacote.

`files` também exclui `!node_modules/**`: sem isso o `app.asar` levava 49 MB de dependências que o `dist/` já embute
(medido: 49 MB → 1,1 MB).

### 5. Microsoft Store (dono + IA)
`docs/lojas/MICROSOFT-STORE.md`: criar conta no Partner Center (individual), reservar o nome "Pulse Player", copiar
a identidade do pacote para o `electron-builder.json`, ficha reaproveitando `docs/lojas/PUBLICACAO.md`, classificação
IARC, envio do `.appx` do CI. Capacidade `runFullTrust` é padrão do Electron e a Store aceita com justificativa
("app Electron empacotado").

## Alternativas consideradas
- **Testar o `main.cjs` com o Electron de verdade (Playwright `_electron`).** Cobre mais, mas é lento, precisa de tela
  no CI e o MCP do Playwright nem conecta aqui. Fica para depois; as regras puras pegam as regressões de segurança.
- **CSP por `onHeadersReceived` no `main.cjs`.** Respostas `file://` não passam de forma confiável pelo `webRequest`.
  A meta tag no HTML é garantida.
- **Script que lê a versão do `build.gradle` na hora do build.** Mais uma peça; um teste de guarda que exige as duas
  iguais resolve com zero código de build.
- **`electron-builder.yml`.** Pediria dependência de YAML só para o teste. JSON é aceito igual.

## Riscos e mitigação
| Risco | Mitigação |
|---|---|
| CSP quebra algo (hls.js usa `blob:` em worker, Vue `:style`) | `worker-src blob:`, `style-src 'unsafe-inline'`; teste manual com `npm run mock` antes do envio |
| Versão esquecida ao subir o Android | Teste de guarda falha no CI |
| Identidade do pacote errada → Store recusa | Copiada do Partner Center; o validador da Store acusa na hora do envio |
| `makeappx` não existe na máquina | O `windows-latest` do CI tem o Windows SDK; localmente o dono usa o artefato do CI |
| Store rejeita por `runFullTrust` | Justificativa padrão; centenas de apps Electron na Store |

## Plano de implementação
1. **(TDD)** `desktop/rules.cjs` + `tests/desktopRules.test.js`; `main.cjs` usa as regras.
2. **(TDD)** `scripts/desktop-csp.mjs` + `tests/desktopCsp.test.js`; plugin no `vite.config.js`.
3. **(TDD)** `tests/desktopPackage.test.js` → `electron-builder.json`, `"main"`, versão `2.4.0`, ícones, `.gitignore`.
4. `electron-builder` instalado; `desktop:build` gerando `.appx` local ou no CI.
5. `build-desktop.yml`.
6. `docs/lojas/MICROSOFT-STORE.md` + item do `docs/PLANO.md` atualizado.
7. Dono: Partner Center, identidade no JSON, envio.

## Perguntas em aberto
- **Identidade do pacote** (`identityName`, `publisher` = `CN=...`, `publisherDisplayName`): só existe depois que o dono
  reservar o nome no Partner Center. Até lá ficam valores provisórios marcados no JSON; o `.appx` gera, mas a Store
  recusa.
- Conta individual ou empresa no Partner Center? (muda o `publisherDisplayName` mostrado na loja)
