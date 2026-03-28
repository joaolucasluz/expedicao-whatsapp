# Guia rápido: Oracle Free Tier + Cloudflare Tunnel

## 1. Criar a VM
- Crie uma VM Ubuntu Always Free.
- Libere SSH no security list.
- Conecte via `ssh ubuntu@SEU_IP`.

## 2. Instalar Node 22
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v
npm -v
```

## 3. Subir o projeto
```bash
mkdir -p ~/apps
cd ~/apps
# envie o zip e extraia
unzip expedicao-whatsapp-pro-demo.zip -d expedicao
cd expedicao
npm install
cp .env.example .env
nano .env
```

## 4. Primeiro teste em modo simulado
```env
WHATSAPP_SIMULATE=true
ENABLE_WHATSAPP=true
GEMINI_API_KEY=
```

```bash
npm start
```
Abra a porta 3000 temporariamente ou use túnel.

## 5. Rodar com PM2
```bash
sudo npm install -g pm2
pm2 start ecosystem.config.js
pm2 save
pm2 startup
```

## 6. Cloudflare Tunnel (sem abrir a porta pública)
Instale `cloudflared` e crie um túnel apontando para `http://localhost:3000`.

Exemplo conceitual:
```bash
cloudflared tunnel login
cloudflared tunnel create expedicao-demo
cloudflared tunnel route dns expedicao-demo painel.seudominio.com
```

Arquivo de configuração:
```yaml
tunnel: SEU_TUNNEL_ID
credentials-file: /home/ubuntu/.cloudflared/SEU_TUNNEL_ID.json

ingress:
  - hostname: painel.seudominio.com
    service: http://localhost:3000
  - service: http_status:404
```

Rodar:
```bash
cloudflared tunnel run expedicao-demo
```

## 7. Virar para modo real
No `.env`:
```env
WHATSAPP_SIMULATE=false
GEMINI_API_KEY=sua_chave
```

Reinicie o PM2:
```bash
pm2 restart expedicao-whatsapp-pro
```

O QR Code vai aparecer no terminal/log do processo.
