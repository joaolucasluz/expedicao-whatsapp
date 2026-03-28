# Expedição WhatsApp Pro Demo

Versão reestruturada do seu projeto para demonstração profissional, com:

- servidor Node.js modular;
- banco SQLite local (`storage/app.db`);
- histórico completo de contatos, conversas e mensagens;
- painel de operação (`/`) para liberar placa e escolher destinos da automação;
- painel ADM (`/admin`) com:
  - liga/desliga global da IA;
  - modo de resposta da IA;
  - bloqueio por número;
  - modo "somente humano" por contato;
  - histórico de mensagens;
  - envio manual;
  - simulador de mensagem recebida;
  - área para "ensinar" a IA com base de conhecimento;
  - cadastro dos destinos que receberão a mensagem de *placa liberada*;
  - auditoria das alterações.

## Requisitos

- Node.js 22+
- npm
- para uso real de WhatsApp: ambiente com Chrome/Chromium compatível com `whatsapp-web.js`

## 1) Instalação

```bash
npm install
cp .env.example .env
npm start
```

## 2) Modos de execução

### Modo simulado (recomendado para estudar e demonstrar)

Edite o `.env`:

```env
ENABLE_WHATSAPP=true
WHATSAPP_SIMULATE=true
GEMINI_API_KEY=
```

Nesse modo:
- nenhuma mensagem real é enviada;
- tudo entra no banco e no histórico;
- você pode usar o simulador do painel admin para testar o fluxo completo.

### Modo real com WhatsApp Web

```env
ENABLE_WHATSAPP=true
WHATSAPP_SIMULATE=false
GEMINI_API_KEY=sua_chave
```

Ao subir o servidor, o QR Code aparecerá no terminal.

## 3) Onde controlar para quem vai a mensagem de placa liberada

No painel de operação (`/`):
- marque se quer notificar o motorista;
- marque se quer notificar destinos cadastrados;
- escolha os destinos cadastrados que receberão a mensagem.

No painel admin (`/admin`), aba **Destinos da automação**:
- cadastre números;
- defina quais estão ativos;
- escolha quais estão aptos a receber liberação.

## 4) Onde controlar a IA

No painel admin:

### Aba **Configurações**
- ligar/desligar IA globalmente;
- escolher modo `all` ou `only_allowed`;
- editar prompt mestre;
- editar mensagem fallback;
- editar template da notificação.

### Aba **Contatos / IA**
Para cada número você pode:
- permitir IA;
- bloquear IA;
- marcar como `somente humano`.

## 5) Onde ensinar a IA

Painel admin → aba **Ensinar a IA**

Cadastre:
- regras operacionais;
- tom de voz;
- políticas internas;
- respostas padrão.

Esses itens entram no contexto usado na chamada para a Gemini.

## 6) Banco de dados

Arquivo:

```txt
storage/app.db
```

Tabelas principais:
- `contacts`
- `conversations`
- `messages`
- `releases`
- `release_targets`
- `knowledge_items`
- `settings`
- `audit_logs`

## 7) Fluxo inteligente implementado

Quando chega uma mensagem no WhatsApp:
1. o contato é criado/atualizado;
2. a mensagem é salva no banco;
3. o sistema verifica bloqueios e regras de atendimento;
4. se houver placa na mensagem, responde por regra de negócio antes de usar IA;
5. se não houver regra direta, monta contexto com histórico + conhecimento + prompt mestre;
6. chama a Gemini;
7. salva a resposta enviada;
8. registra auditoria.

## 8) Sugestão de deploy na Oracle Free Tier

1. Criar VM Ubuntu Always Free.
2. Instalar Node.js 22.
3. Copiar projeto.
4. Rodar `npm install`.
5. Configurar `.env`.
6. Subir com PM2:

```bash
npm install -g pm2
pm2 start ecosystem.config.js
pm2 save
```

7. Publicar via Cloudflare Tunnel ou Nginx reverse proxy.

## 9) Melhorias futuras já preparadas pela arquitetura

- autenticação no painel admin;
- anexos e mídia;
- fila de reenvio;
- múltiplas sessões WhatsApp;
- troca de `whatsapp-web.js` por API oficial no futuro;
- dashboard com gráficos;
- exportação CSV/PDF.
