const EventEmitter = require('events');
const qrcode = require('qrcode-terminal');
const { Client, LocalAuth } = require('whatsapp-web.js');
const config = require('./config');

function createWhatsAppService({ db, aiService }) {
  const emitter = new EventEmitter();
  let client = null;
  let lastQr = null;
  let status = {
    state: config.simulateWhatsApp ? 'simulated' : 'starting',
    ready: config.simulateWhatsApp,
    last_qr_at: null,
    last_ready_at: null,
    info: 'Inicializando serviço'
  };

  function setStatus(partial) {
    status = { ...status, ...partial };
    emitter.emit('status', status);
  }

  async function initialize() {
    if (config.simulateWhatsApp) {
      setStatus({ state: 'simulated', ready: true, info: 'Modo simulado ativo' });
      console.log('🧪 WhatsApp em modo simulado. Nenhuma mensagem real será enviada.');
      return;
    }

    client = new Client({
      authStrategy: new LocalAuth({
        clientId: config.whatsappClientId,
        dataPath: config.whatsappSessionPath
      }),
      puppeteer: {
        args: ['--no-sandbox', '--disable-setuid-sandbox']
      }
    });

    client.on('qr', qr => {
      lastQr = qr;
      setStatus({ state: 'qr_required', ready: false, last_qr_at: new Date().toISOString(), info: 'Escaneie o QR Code no terminal' });
      qrcode.generate(qr, { small: true });
    });

    client.on('authenticated', () => {
      setStatus({ state: 'authenticated', ready: false, info: 'Sessão autenticada' });
    });

    client.on('ready', () => {
      setStatus({ state: 'ready', ready: true, last_ready_at: new Date().toISOString(), info: 'WhatsApp conectado' });
      console.log('✅ WhatsApp conectado.');
    });

    client.on('disconnected', reason => {
      setStatus({ state: 'disconnected', ready: false, info: `Desconectado: ${reason}` });
      console.log('⚠️ WhatsApp desconectado:', reason);
    });

    client.on('message', async msg => {
      try {
        await handleInboundMessage(msg);
      } catch (error) {
        console.error('Falha ao processar mensagem recebida:', error);
      }
    });

    await client.initialize();
  }

  async function handleInboundMessage(msg) {
    const settings = db.getSettings();
    if (!msg || !msg.from) return null;

    if (settings.ignoreStatusBroadcast && msg.from === 'status@broadcast') return null;
    if (settings.ignoreNewsletters && msg.from.includes('@newsletter')) return null;
    if (settings.ignoreGroups && msg.from.endsWith('@g.us')) return null;

    const displayName = msg.notifyName || msg._data?.notifyName || msg._data?.pushname || null;
    const contact = db.getOrCreateContact(msg.from, { display_name: displayName });
    db.addMessage({
      contact_id: contact.id,
      phone: msg.from,
      display_name: displayName,
      whatsapp_message_id: msg.id?._serialized || null,
      direction: 'inbound',
      body: msg.body || '',
      message_type: msg.type || 'text',
      metadata: {
        from: msg.from,
        has_media: Boolean(msg.hasMedia),
        timestamp: msg.timestamp || null
      }
    });

    const replyResult = await aiService.generateReply({
      messageText: msg.body || '',
      phone: msg.from,
      displayName
    });

    if (!replyResult?.reply) {
      db.addAuditLog('message.reply_skipped', 'contact', String(contact.id), replyResult || { reason: 'unknown' });
      return replyResult;
    }

    const sendResult = await sendMessage(msg.from, replyResult.reply, {
      contact_id: contact.id,
      reason: replyResult.reason,
      automated: true
    });

    if (replyResult.type === 'handoff') {
      db.updateConversation(contact.id, { human_takeover: true, status: 'human_handoff', unread_count: 0 });
    } else {
      db.markConversationRead(contact.id);
    }

    return { replyResult, sendResult };
  }

  async function sendMessage(phone, text, options = {}) {
    const normalizedPhone = normalizePhone(phone);
    const contact = options.contact_id ? db.getContactById(options.contact_id) : db.getOrCreateContact(normalizedPhone);
    let sendPayload = null;
    let ok = false;
    let error = null;

    if (config.simulateWhatsApp) {
      ok = true;
      sendPayload = { id: { _serialized: `sim-${Date.now()}` } };
    } else if (!client || !status.ready) {
      error = 'WhatsApp não está pronto';
    } else {
      try {
        sendPayload = await client.sendMessage(normalizedPhone, text);
        ok = true;
      } catch (err) {
        error = err.message;
      }
    }

    db.addMessage({
      contact_id: contact.id,
      phone: normalizedPhone,
      direction: 'outbound',
      body: text,
      whatsapp_message_id: sendPayload?.id?._serialized || null,
      message_type: 'text',
      metadata: {
        ok,
        error,
        automated: Boolean(options.automated),
        reason: options.reason || null,
        simulated: config.simulateWhatsApp
      }
    });

    db.addAuditLog('message.sent', 'contact', String(contact.id), {
      ok,
      phone: normalizedPhone,
      automated: Boolean(options.automated),
      reason: options.reason || null,
      error
    });

    return {
      ok,
      phone: normalizedPhone,
      simulated: config.simulateWhatsApp,
      error,
      whatsapp_id: sendPayload?.id?._serialized || null
    };
  }

  async function sendReleaseNotifications(release) {
    const settings = db.getSettings();
    const text = renderTemplate(settings.releaseMessageTemplate, {
      plate: release.plate,
      driver_name: release.driver_name || 'Não informado',
      invoice_number: release.invoice_number || 'Não informada',
      dock: release.dock || 'Não informada',
      notes: release.notes || 'Sem observações'
    });

    const results = [];

    if (release.notify_driver && release.driver_phone) {
      results.push(await sendMessage(release.driver_phone, text, { reason: 'release_driver', automated: true }));
    }

    if (release.notify_targets) {
      const availableTargets = db.listReleaseTargets({ activeOnly: true }).filter(item => item.receive_release_notifications);
      const selectedIds = Array.isArray(release.selected_target_ids) && release.selected_target_ids.length
        ? new Set(release.selected_target_ids.map(Number))
        : null;

      for (const target of availableTargets) {
        if (selectedIds && !selectedIds.has(Number(target.id))) continue;
        results.push(await sendMessage(target.phone, text, { reason: 'release_target', automated: true }));
      }
    }

    db.updateReleaseNotificationResult(release.id, results);
    return results;
  }

  async function simulateInboundMessage({ phone, text, display_name }) {
    const fakeMsg = {
      from: normalizePhone(phone),
      body: text,
      type: 'chat',
      hasMedia: false,
      timestamp: Date.now(),
      notifyName: display_name || 'Contato Simulado',
      id: { _serialized: `sim-in-${Date.now()}` }
    };
    return handleInboundMessage(fakeMsg);
  }

  return {
    initialize,
    sendMessage,
    sendReleaseNotifications,
    simulateInboundMessage,
    getStatus() {
      return {
        ...status,
        simulate: config.simulateWhatsApp,
        last_qr: lastQr
      };
    },
    on: emitter.on.bind(emitter)
  };
}

function normalizePhone(value) {
  const trimmed = String(value || '').trim();
  if (trimmed.includes('@c.us') || trimmed.includes('@g.us') || trimmed.includes('@newsletter') || trimmed === 'status@broadcast') {
    return trimmed;
  }
  const digits = trimmed.replace(/\D/g, '');
  return `${digits}@c.us`;
}

function renderTemplate(template, values) {
  return String(template || '').replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_, key) => values[key] ?? '');
}

module.exports = createWhatsAppService;
