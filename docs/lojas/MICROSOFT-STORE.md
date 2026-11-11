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

   em `desktop/electron-builder.json` (já preenchido em 2026-11-11). Commit, CI gera o `.appx` final.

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
- `npm run desktop` e `npm run desktop:build` usam `--mode desktop`: licença, pareamento, versão da loja (sem preço) e
  CSP vêm de `desktop/build-env.json`, igual no CI. Trocou URL ou chave no GitHub (`vars.PULSE_*`)? Atualize esse arquivo.
- Local: `npm run desktop` abre o app sem pacote.
- O `makeappx.exe` que o electron-builder baixa pode ser bloqueado pelo Windows (Smart App Control: `spawn UNKNOWN`).
  O `release/__appx-x64/` (manifesto + `mapping.txt`) fica pronto mesmo assim; empacote com o `makeappx` do Windows
  SDK, que não é bloqueado (bash):
  `"/c/Program Files (x86)/Windows Kits/10/bin/10.0.26100.0/x64/makeappx.exe" pack //o //f release/__appx-x64/mapping.txt //p "release/Pulse Player 2.4.0.appx"`
- Instalar sem assinatura (precisa do **Modo de Desenvolvedor** ligado em Configurações → Sistema → Para
  desenvolvedores), PowerShell:
  `& "C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64\makeappx.exe" unpack /o /p "release\Pulse Player 2.4.0.appx" /d release\layout`
  e depois `Add-AppxPackage -Register release\layout\AppxManifest.xml`. Remover: `Get-AppxPackage *PulsePlayer* | Remove-AppxPackage`.
- Antes do envio: **Windows App Certification Kit** (`appcert.exe`, já instalado com o SDK) sobre o `.appx`.

## Envios
| # | Data | Arquivo | SHA-256 | Situação |
|---|---|---|---|---|
| 1 | 2026-11-11 | `Pulse Play 2.4.0.appx` (163 MB, gerado do commit desta branch; WACK: PASS) | `8226042c1849cb4bef5601dd26be4520772cff94ce6905626f595f44516776b0` | Em certificação |

Produto: **Pulse Play** (nome da loja; "Pulse Player" já era de outro desenvolvedor). Identidade `eduardovalerio.PulsePlay`, editor `eduardo_valerio`, ID da Store `9PC8CLG36ZJ3`. O `.appx` não vai para o Git (`release/` é ignorado): guarde uma cópia fora do worktree.
