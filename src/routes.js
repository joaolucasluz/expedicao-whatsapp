const express = require('express');
const config = require('./config');

function createApiRouter({ db, aiService, whatsappService }) {
  const router = express.Router();

  router.get('/health', (req, res) => {
    res.json({
      ok: true,
      app: 'expedicao-whatsapp-pro-demo',
      company: db.getSettings().companyName,
      whatsapp: whatsappService.getStatus(),
      now: new Date().toISOString()
    });
  });

  router.get('/dashboard', (req, res) => {
    res.json({
      ok: true,
      dashboard: db.getDashboard(),
      whatsapp: whatsappService.getStatus()
    });
  });

  router.get('/settings', (req, res) => {
    res.json({ ok: true, settings: db.getSettings() });
  });

  router.put('/settings', (req, res) => {
    const settings = db.updateSettings(req.body || {});
    res.json({ ok: true, settings });
  });

  router.get('/release-targets', (req, res) => {
    res.json({ ok: true, items: db.listReleaseTargets() });
  });

  router.post('/release-targets', (req, res) => {
    const item = db.upsertReleaseTarget(req.body || {});
    res.json({ ok: true, item });
  });

  router.put('/release-targets/:id', (req, res) => {
    const item = db.upsertReleaseTarget({ ...req.body, id: Number(req.params.id) });
    res.json({ ok: true, item });
  });

  router.delete('/release-targets/:id', (req, res) => {
    db.deleteReleaseTarget(Number(req.params.id));
    res.json({ ok: true });
  });

  router.get('/knowledge', (req, res) => {
    res.json({ ok: true, items: db.listKnowledgeItems() });
  });

  router.post('/knowledge', (req, res) => {
    const item = db.upsertKnowledgeItem(req.body || {});
    res.json({ ok: true, item });
  });

  router.put('/knowledge/:id', (req, res) => {
    const item = db.upsertKnowledgeItem({ ...req.body, id: Number(req.params.id) });
    res.json({ ok: true, item });
  });

  router.delete('/knowledge/:id', (req, res) => {
    db.deleteKnowledgeItem(Number(req.params.id));
    res.json({ ok: true });
  });

  router.get('/contacts', (req, res) => {
    res.json({ ok: true, items: db.listContacts() });
  });

  router.put('/contacts/:id', (req, res) => {
    const item = db.updateContact(Number(req.params.id), req.body || {});
    if (!item) return res.status(404).json({ ok: false, error: 'Contato não encontrado' });
    if (req.body?.mark_read) {
      db.markConversationRead(Number(req.params.id));
    }
    res.json({ ok: true, item });
  });

  router.get('/contacts/:id/messages', (req, res) => {
    const item = db.getContactById(Number(req.params.id));
    if (!item) return res.status(404).json({ ok: false, error: 'Contato não encontrado' });
    db.markConversationRead(item.id);
    res.json({ ok: true, contact: item, items: db.listMessagesByContact(item.id, 200) });
  });

  router.post('/messages/send', async (req, res) => {
    const { phone, text } = req.body || {};
    if (!phone || !text) {
      return res.status(400).json({ ok: false, error: 'phone e text são obrigatórios' });
    }
    const result = await whatsappService.sendMessage(phone, text, { automated: false, reason: 'manual_admin' });
    res.json({ ok: true, result });
  });

  router.post('/messages/simulate-inbound', async (req, res) => {
    const { phone, text, display_name } = req.body || {};
    if (!phone || !text) {
      return res.status(400).json({ ok: false, error: 'phone e text são obrigatórios' });
    }
    const result = await whatsappService.simulateInboundMessage({ phone, text, display_name });
    res.json({ ok: true, result });
  });

  router.get('/releases', (req, res) => {
    res.json({ ok: true, items: db.listReleases({ status: req.query.status || 'all' }) });
  });

  router.post('/releases', async (req, res) => {
    const body = req.body || {};
    if (!body.plate) {
      return res.status(400).json({ ok: false, error: 'plate é obrigatório' });
    }

    const release = db.createRelease({
      plate: body.plate,
      operator_name: body.operator_name || db.getSettings().defaultOperatorName,
      driver_name: body.driver_name,
      driver_phone: body.driver_phone,
      invoice_number: body.invoice_number,
      cargo_description: body.cargo_description,
      dock: body.dock,
      notes: body.notes,
      destination_mode: body.destination_mode,
      notify_driver: Boolean(body.notify_driver),
      notify_targets: Boolean(body.notify_targets),
      selected_target_ids: body.selected_target_ids || []
    });

    let notifications = [];
    try {
      notifications = await whatsappService.sendReleaseNotifications(release);
    } catch (error) {
      notifications = [{ ok: false, error: error.message }];
      db.updateReleaseNotificationResult(release.id, notifications);
    }

    res.json({ ok: true, release: db.getReleaseById(release.id), notifications });
  });

  router.patch('/releases/:id/complete', (req, res) => {
    const release = db.completeRelease(Number(req.params.id));
    res.json({ ok: true, release });
  });

  router.get('/whatsapp/status', (req, res) => {
    res.json({ ok: true, whatsapp: whatsappService.getStatus() });
  });

  router.post('/ai/test', async (req, res) => {
    const result = await aiService.testPrompt(req.body?.text || 'Olá, tudo bem?');
    res.json({ ok: true, result });
  });

  router.get('/audit', (req, res) => {
    res.json({ ok: true, items: db.listAuditLogs(200) });
  });

  router.get('/bootstrap', (req, res) => {
    res.json({
      ok: true,
      company: db.getSettings().companyName,
      defaults: {
        operator_name: db.getSettings().defaultOperatorName,
        whatsapp_simulate: config.simulateWhatsApp
      },
      release_targets: db.listReleaseTargets({ activeOnly: true })
    });
  });

  return router;
}

module.exports = createApiRouter;
