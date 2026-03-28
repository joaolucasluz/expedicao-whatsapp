try { require('dotenv').config(); } catch (_) {}
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs-extra');
const createDatabase = require('./src/database');
const createAiService = require('./src/ai-service');
const createWhatsAppService = require('./src/whatsapp-service');
const createApiRouter = require('./src/routes');

const app = express();
const port = Number(process.env.PORT || 3000);

fs.ensureDirSync(path.resolve(process.cwd(), 'storage'));

const db = createDatabase();
const aiService = createAiService({ db });
const whatsappService = createWhatsAppService({ db, aiService });

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/healthz', (req, res) => {
  res.json({ ok: true, status: 'running', now: new Date().toISOString() });
});

app.use('/api', createApiRouter({ db, aiService, whatsappService }));

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.use((err, req, res, next) => {
  console.error('Erro interno:', err);
  res.status(500).json({ ok: false, error: 'Erro interno do servidor', detail: err.message });
});

app.listen(port, async () => {
  console.log(`\n================================================`);
  console.log(`🚀 Servidor online em http://localhost:${port}`);
  console.log(`📊 Painel admin em http://localhost:${port}/admin`);
  console.log(`================================================\n`);

  if (process.env.ENABLE_WHATSAPP !== 'false') {
    try {
      await whatsappService.initialize();
    } catch (error) {
      console.error('Falha ao inicializar WhatsApp:', error.message);
    }
  } else {
    console.log('ℹ️ WhatsApp desabilitado por ENABLE_WHATSAPP=false');
  }
});
