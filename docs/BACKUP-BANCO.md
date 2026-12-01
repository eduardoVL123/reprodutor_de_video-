# Backup e restauração do banco de licenças

Plano de robustez, item 7. O banco `pulse-license` (Cloudflare D1) guarda aparelhos, ativações, pedidos, revendas
e assinaturas. Ele **tem dados de clientes**: nenhum arquivo de backup entra no Git nem fica dentro da pasta do
projeto.

Todos os comandos são **PowerShell**, rodados na raiz do projeto que está publicado (hoje o worktree
`C:\dev\reprodutor_de_video\.claude\worktrees\project-review-updates-1b0035`; depois do merge, a pasta principal).

## 1. Backup semanal automático (tarefa do Windows)

`scripts/backup-licenca.ps1` exporta o banco para `D:\backups\pulse-license\pulse-license-AAAA-MM-DD.sql`, recusa
arquivo vazio, registra tudo em `backup.log` na mesma pasta e apaga os com mais de 24 meses (a política de
privacidade promete apagar dados antigos, `PRIVACY.md`, e um backup velho guardaria o que já foi apagado).

Primeiro backup, na hora (na pasta principal do projeto, depois do merge):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\backup-licenca.ps1
```

Agendar todo domingo às 10h. Se o PC estiver desligado, roda assim que ligar:

```powershell
Register-ScheduledTask -TaskName 'Pulse - backup do banco de licencas' -Action (New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -File "C:\dev\reprodutor_de_video\scripts\backup-licenca.ps1"') -Trigger (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At 10am) -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable)
```

- **Cópia fora do PC:** acrescente `-Copia "<pasta do OneDrive/Google Drive>"` ao `-Argument` acima (ou rode à mão
  com `-Copia E:\` num pendrive). O arquivo tem dados de clientes: só em nuvem com senha forte e verificação em duas
  etapas.
- **Conferir:** `Get-Content D:\backups\pulse-license\backup.log -Tail 5`. "FALHOU ... login" = rode
  `npx wrangler login` de novo.
- Rode também à mão antes de qualquer mudança grande no banco.
- O export trava o banco por alguns segundos enquanto roda; por isso domingo de manhã, fora do pico.

## 2. Voltar no tempo (até 30 dias, sem arquivo)

O D1 guarda sozinho o histórico dos últimos 30 dias ("Time Travel"). É o caminho para desfazer um erro recente,
como um comando apagado sem querer.

Ver o ponto de restauração de um horário (horário em UTC; Brasília é UTC-3):

```powershell
npx wrangler d1 time-travel info pulse-license --timestamp 2026-11-10T18:00:00Z --config server/license/wrangler.jsonc
```

Restaurar o banco inteiro para aquele horário:

```powershell
npx wrangler d1 time-travel restore pulse-license --timestamp 2026-11-10T18:00:00Z --config server/license/wrangler.jsonc
```

**Atenção:** tudo o que aconteceu depois desse horário some (pagamentos, ativações). Antes de restaurar, faça o
backup do passo 1 e anote o "bookmark" que o comando mostra: ele permite desfazer a restauração.

## 3. Restaurar de um arquivo (mais de 30 dias, ou banco novo)

Só num banco **vazio** (o arquivo cria as tabelas). Para trocar o banco inteiro:

1. Crie um banco novo: `npx wrangler d1 create pulse-license-restaurado` (ou no painel da Cloudflare, Workers &
   Pages → D1). Anote o `database_id` que ele mostra.
2. Troque o `database_name` e o `database_id` em `server/license/wrangler.jsonc` pelos do banco novo.
3. Carregue o arquivo no banco novo:

   ```powershell
   npx wrangler d1 execute pulse-license-restaurado --remote --config server/license/wrangler.jsonc --file "D:\backups\pulse-license\pulse-license-2026-11-10.sql"
   ```

4. Publique (`npm run license:deploy`) e faça o commit do `wrangler.jsonc`.

Pagamentos feitos entre a data do arquivo e a restauração ficam fora: confira em Pagamentos no painel e no
Mercado Pago, e use "Reprocessar" nos que faltarem.
