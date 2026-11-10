# Microsoft Store — roteiro de envio (RFC-027)

O `.appx` sai do CI (workflow **App de PC (Microsoft Store)**, artefato `pulse-player-appx`). A Store assina o pacote;
não há certificado nosso.

## 1. Conta (dono)
1. Partner Center → programa **Apps e jogos** (conta individual ou empresa).
2. **Reservar o nome** "Pulse Player".
3. Em *Gerenciamento de produto → Identidade do produto*, copiar:
   - `Package/Identity/Name` → `appx.identityName`
   - `Package/Identity/Publisher` (`CN=...`) → `appx.publisher`
   - `Package/Properties/PublisherDisplayName` → `appx.publisherDisplayName`

   em `desktop/electron-builder.json` (hoje com valores `PROVISORIO`). Commit, CI gera o `.appx` final.

## 2. Ficha
- Textos, capturas e política de privacidade: reaproveitar `docs/lojas/PUBLICACAO.md` (mesma regra das outras lojas:
  nenhum conteúdo fornecido, sem marcas de terceiros, sem preço dentro do app).
- Classificação etária: questionário IARC, mesmas respostas da Google Play.
- Preço: gratuito (a ativação é pelo site, como na Play).

## 3. Envio
- *Pacotes*: subir o `.appx` do artefato do CI. Plataforma: Windows 10/11 Desktop, x64.
- *Capacidades*: `runFullTrust` aparece por ser app Electron. Justificativa: "Aplicativo desktop empacotado
  (Electron); precisa de acesso de rede para reproduzir as listas do próprio usuário."
- Cada envio precisa de versão maior: subir `versionName` no `android/app/build.gradle` **e** `version` no
  `package.json` juntos (o teste `tests/desktopPackage.test.js` falha se divergirem).

## Testar antes de enviar
- Local: `npm run desktop` abre o app sem pacote.
- O `makeappx.exe` que o electron-builder baixa pode ser bloqueado pelo Windows (Smart App Control: `spawn UNKNOWN`).
  Nesse caso use o `.appx` do CI, ou `npx electron-builder --win dir --config desktop/electron-builder.json` e abra
  `release/win-unpacked/Pulse Player.exe`.
