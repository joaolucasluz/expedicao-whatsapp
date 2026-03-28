const fs = require('fs-extra');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

const DEFAULT_SETTINGS = {
  companyName: config.companyName,
  defaultOperatorName: config.defaultOperatorName,
  aiEnabled: true,
  aiMode: 'all',
  aiModel: config.geminiModel,
  aiTemperature: config.geminiTemperature,
  aiSystemPrompt: [
    'Você é a assistente virtual da expedição.',
    'Responda em português do Brasil, de forma profissional, curta e útil.',
    'Se houver uma dúvida operacional crítica, oriente o contato de forma segura e objetiva.',
    'Nunca invente placa liberada, nota ou status: use apenas o contexto enviado pelo sistema.'
  ].join(' '),
  aiFallbackMessage: 'Olá. Recebi sua mensagem e vou encaminhar para o fluxo correto da expedição.',
  humanHandoffMessage: 'Perfeito. Vou encaminhar seu atendimento para um operador humano. Aguarde um instante.',
  releaseMessageTemplate: '🚚 *Placa liberada*\nPlaca: {{plate}}\nMotorista: {{driver_name}}\nNota: {{invoice_number}}\nDoca: {{dock}}\nObservações: {{notes}}',
  autoSendReleaseToTargets: true,
  ignoreGroups: true,
  ignoreNewsletters: true,
  ignoreStatusBroadcast: true,
  saveInboundMediaMetadata: true,
  adminNotes: 'Use o painel admin para configurar destinos de notificação, contatos bloqueados e base de conhecimento.'
};

function createDatabase() {
  fs.ensureDirSync(path.dirname(config.databasePath));
  const db = new DatabaseSync(config.databasePath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT NOT NULL UNIQUE,
      display_name TEXT,
      label TEXT,
      notes TEXT,
      ai_allowed INTEGER NOT NULL DEFAULT 1,
      ai_blocked INTEGER NOT NULL DEFAULT 0,
      human_only INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_message_at TEXT
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contact_id INTEGER NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'open',
      human_takeover INTEGER NOT NULL DEFAULT 0,
      unread_count INTEGER NOT NULL DEFAULT 0,
      assigned_to TEXT,
      last_message_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      contact_id INTEGER NOT NULL,
      whatsapp_message_id TEXT,
      direction TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'whatsapp',
      message_type TEXT NOT NULL DEFAULT 'text',
      body TEXT,
      metadata_json TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(whatsapp_message_id),
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS releases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plate TEXT NOT NULL,
      operator_name TEXT,
      driver_name TEXT,
      driver_phone TEXT,
      invoice_number TEXT,
      cargo_description TEXT,
      dock TEXT,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'released',
      destination_mode TEXT NOT NULL DEFAULT 'targets',
      notify_driver INTEGER NOT NULL DEFAULT 0,
      notify_targets INTEGER NOT NULL DEFAULT 1,
      selected_target_ids_json TEXT,
      notification_result_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      released_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS release_targets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      description TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      receive_release_notifications INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS knowledge_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'geral',
      content TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      priority INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details_json TEXT,
      created_at TEXT NOT NULL
    );
  `);

  const now = isoNow();
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)');
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(key, JSON.stringify(value), now);
  }

  const knowledgeCount = db.prepare('SELECT COUNT(*) AS count FROM knowledge_items').get().count;
  if (!knowledgeCount) {
    const insertKnowledge = db.prepare(`
      INSERT INTO knowledge_items (title, category, content, active, priority, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertKnowledge.run('Saudação institucional', 'tom', 'Cumprimente de maneira profissional, curta e cordial.', 1, 3, now, now);
    insertKnowledge.run('Escopo da operação', 'processo', 'A assistente cuida de dúvidas sobre liberação de placa, status da nota, doca, retirada e orientação inicial.', 1, 5, now, now);
    insertKnowledge.run('Encaminhamento humano', 'processo', 'Se o contato pedir operador humano, registrar takeover e responder que um operador assumirá.', 1, 5, now, now);
  }

  const seedTargetCount = db.prepare('SELECT COUNT(*) AS count FROM release_targets').get().count;
  if (!seedTargetCount) {
    const insertTarget = db.prepare(`
      INSERT INTO release_targets (name, phone, description, active, receive_release_notifications, created_at, updated_at)
      VALUES (?, ?, ?, 1, 1, ?, ?)
    `);
    insertTarget.run('Equipe de Expedição', '554199999999@c.us', 'Exemplo: substitua por um número real no admin.', now, now);
  }

  function parseJson(value) {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }

  function serialize(value) {
    return JSON.stringify(value ?? null);
  }

  function rowToContact(row) {
    if (!row) return null;
    return {
      ...row,
      ai_allowed: Boolean(row.ai_allowed),
      ai_blocked: Boolean(row.ai_blocked),
      human_only: Boolean(row.human_only),
      archived: Boolean(row.archived)
    };
  }

  function rowToConversation(row) {
    if (!row) return null;
    return {
      ...row,
      human_takeover: Boolean(row.human_takeover)
    };
  }

  function rowToRelease(row) {
    if (!row) return null;
    return {
      ...row,
      notify_driver: Boolean(row.notify_driver),
      notify_targets: Boolean(row.notify_targets),
      selected_target_ids: row.selected_target_ids_json ? parseJson(row.selected_target_ids_json) : [],
      notification_result: row.notification_result_json ? parseJson(row.notification_result_json) : null
    };
  }

  function rowToTarget(row) {
    if (!row) return null;
    return {
      ...row,
      active: Boolean(row.active),
      receive_release_notifications: Boolean(row.receive_release_notifications)
    };
  }

  function rowToKnowledge(row) {
    if (!row) return null;
    return {
      ...row,
      active: Boolean(row.active)
    };
  }

  return {
    raw: db,
    defaults: DEFAULT_SETTINGS,

    getSettings() {
      const rows = db.prepare('SELECT key, value FROM settings').all();
      const settings = { ...DEFAULT_SETTINGS };
      for (const row of rows) settings[row.key] = parseJson(row.value);
      return settings;
    },

    updateSettings(partial) {
      const now = isoNow();
      const upsert = db.prepare(`
        INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at
      `);
      for (const [key, value] of Object.entries(partial)) {
        upsert.run(key, serialize(value), now);
      }
      this.addAuditLog('settings.updated', 'settings', 'global', partial);
      return this.getSettings();
    },

    listKnowledgeItems({ activeOnly = false } = {}) {
      const sql = activeOnly
        ? 'SELECT * FROM knowledge_items WHERE active = 1 ORDER BY priority DESC, updated_at DESC'
        : 'SELECT * FROM knowledge_items ORDER BY active DESC, priority DESC, updated_at DESC';
      return db.prepare(sql).all().map(rowToKnowledge);
    },

    upsertKnowledgeItem(payload) {
      const now = isoNow();
      if (payload.id) {
        db.prepare(`
          UPDATE knowledge_items
          SET title = ?, category = ?, content = ?, active = ?, priority = ?, updated_at = ?
          WHERE id = ?
        `).run(payload.title, payload.category || 'geral', payload.content, payload.active ? 1 : 0, Number(payload.priority || 1), now, payload.id);
        this.addAuditLog('knowledge.updated', 'knowledge_item', String(payload.id), payload);
        return this.getKnowledgeItemById(payload.id);
      }
      const info = db.prepare(`
        INSERT INTO knowledge_items (title, category, content, active, priority, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(payload.title, payload.category || 'geral', payload.content, payload.active === false ? 0 : 1, Number(payload.priority || 1), now, now);
      this.addAuditLog('knowledge.created', 'knowledge_item', String(info.lastInsertRowid), payload);
      return this.getKnowledgeItemById(info.lastInsertRowid);
    },

    getKnowledgeItemById(id) {
      return rowToKnowledge(db.prepare('SELECT * FROM knowledge_items WHERE id = ?').get(id));
    },

    deleteKnowledgeItem(id) {
      db.prepare('DELETE FROM knowledge_items WHERE id = ?').run(id);
      this.addAuditLog('knowledge.deleted', 'knowledge_item', String(id), {});
      return true;
    },

    getOrCreateContact(phone, extras = {}) {
      const normalizedPhone = normalizePhone(phone);
      let contact = rowToContact(db.prepare('SELECT * FROM contacts WHERE phone = ?').get(normalizedPhone));
      const now = isoNow();
      if (!contact) {
        const info = db.prepare(`
          INSERT INTO contacts (phone, display_name, label, notes, ai_allowed, ai_blocked, human_only, archived, created_at, updated_at, last_message_at)
          VALUES (?, ?, ?, ?, 1, 0, 0, 0, ?, ?, ?)
        `).run(normalizedPhone, extras.display_name || null, extras.label || null, extras.notes || null, now, now, extras.last_message_at || null);
        contact = rowToContact(db.prepare('SELECT * FROM contacts WHERE id = ?').get(info.lastInsertRowid));
        this.addAuditLog('contact.created', 'contact', String(contact.id), contact);
      } else if (extras.display_name && extras.display_name !== contact.display_name) {
        db.prepare('UPDATE contacts SET display_name = ?, updated_at = ? WHERE id = ?').run(extras.display_name, now, contact.id);
        contact = rowToContact(db.prepare('SELECT * FROM contacts WHERE id = ?').get(contact.id));
      }
      return contact;
    },

    getContactById(id) {
      return rowToContact(db.prepare('SELECT * FROM contacts WHERE id = ?').get(id));
    },

    listContacts() {
      return db.prepare(`
        SELECT c.*, cv.status AS conversation_status, cv.human_takeover, cv.unread_count
        FROM contacts c
        LEFT JOIN conversations cv ON cv.contact_id = c.id
        ORDER BY COALESCE(c.last_message_at, c.updated_at) DESC, c.id DESC
      `).all().map(row => ({
        ...rowToContact(row),
        conversation_status: row.conversation_status || 'open',
        human_takeover: Boolean(row.human_takeover),
        unread_count: row.unread_count || 0
      }));
    },

    updateContact(id, payload) {
      const current = this.getContactById(id);
      if (!current) return null;
      const next = {
        display_name: payload.display_name ?? current.display_name,
        label: payload.label ?? current.label,
        notes: payload.notes ?? current.notes,
        ai_allowed: payload.ai_allowed ?? current.ai_allowed,
        ai_blocked: payload.ai_blocked ?? current.ai_blocked,
        human_only: payload.human_only ?? current.human_only,
        archived: payload.archived ?? current.archived
      };
      db.prepare(`
        UPDATE contacts
        SET display_name = ?, label = ?, notes = ?, ai_allowed = ?, ai_blocked = ?, human_only = ?, archived = ?, updated_at = ?
        WHERE id = ?
      `).run(next.display_name, next.label, next.notes, next.ai_allowed ? 1 : 0, next.ai_blocked ? 1 : 0, next.human_only ? 1 : 0, next.archived ? 1 : 0, isoNow(), id);
      this.addAuditLog('contact.updated', 'contact', String(id), next);
      return this.getContactById(id);
    },

    touchContact(contactId) {
      db.prepare('UPDATE contacts SET last_message_at = ?, updated_at = ? WHERE id = ?').run(isoNow(), isoNow(), contactId);
    },

    getOrCreateConversation(contactId) {
      let conversation = rowToConversation(db.prepare('SELECT * FROM conversations WHERE contact_id = ?').get(contactId));
      if (!conversation) {
        const now = isoNow();
        const info = db.prepare(`
          INSERT INTO conversations (contact_id, status, human_takeover, unread_count, assigned_to, last_message_at, created_at, updated_at)
          VALUES (?, 'open', 0, 0, NULL, NULL, ?, ?)
        `).run(contactId, now, now);
        conversation = rowToConversation(db.prepare('SELECT * FROM conversations WHERE id = ?').get(info.lastInsertRowid));
      }
      return conversation;
    },

    updateConversation(contactId, payload) {
      const current = this.getOrCreateConversation(contactId);
      const next = {
        status: payload.status ?? current.status,
        human_takeover: payload.human_takeover ?? current.human_takeover,
        unread_count: payload.unread_count ?? current.unread_count,
        assigned_to: payload.assigned_to ?? current.assigned_to,
        last_message_at: payload.last_message_at ?? current.last_message_at
      };
      db.prepare(`
        UPDATE conversations
        SET status = ?, human_takeover = ?, unread_count = ?, assigned_to = ?, last_message_at = ?, updated_at = ?
        WHERE contact_id = ?
      `).run(next.status, next.human_takeover ? 1 : 0, next.unread_count, next.assigned_to, next.last_message_at, isoNow(), contactId);
      return rowToConversation(db.prepare('SELECT * FROM conversations WHERE contact_id = ?').get(contactId));
    },

    getConversationByContactId(contactId) {
      return rowToConversation(db.prepare('SELECT * FROM conversations WHERE contact_id = ?').get(contactId));
    },

    addMessage(payload) {
      const contact = payload.contact_id
        ? this.getContactById(payload.contact_id)
        : this.getOrCreateContact(payload.phone || payload.contact_phone || payload.contactPhone, {
            display_name: payload.display_name
          });
      if (!contact) throw new Error('Contato não encontrado para registrar mensagem');
      const conversation = this.getOrCreateConversation(contact.id);
      const now = payload.created_at || isoNow();
      const finalContactId = contact.id;
      const finalConversationId = payload.conversation_id || conversation.id;

      if (payload.whatsapp_message_id) {
        const exists = db.prepare('SELECT id FROM messages WHERE whatsapp_message_id = ?').get(payload.whatsapp_message_id);
        if (exists) return db.prepare('SELECT * FROM messages WHERE id = ?').get(exists.id);
      }

      const info = db.prepare(`
        INSERT INTO messages (conversation_id, contact_id, whatsapp_message_id, direction, channel, message_type, body, metadata_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        finalConversationId,
        finalContactId,
        payload.whatsapp_message_id || null,
        payload.direction,
        payload.channel || 'whatsapp',
        payload.message_type || 'text',
        payload.body || '',
        serialize(payload.metadata || null),
        now
      );

      this.touchContact(finalContactId);
      const currentConversation = this.getOrCreateConversation(finalContactId);
      const nextUnread = payload.direction === 'inbound'
        ? (currentConversation.unread_count || 0) + 1
        : 0;
      this.updateConversation(finalContactId, {
        unread_count: nextUnread,
        last_message_at: now,
        status: payload.direction === 'inbound' ? 'open' : currentConversation.status
      });
      return db.prepare('SELECT * FROM messages WHERE id = ?').get(info.lastInsertRowid);
    },

    listMessagesByContact(contactId, limit = 100) {
      return db.prepare(`
        SELECT * FROM messages
        WHERE contact_id = ?
        ORDER BY id DESC
        LIMIT ?
      `).all(contactId, limit).map(row => ({
        ...row,
        metadata: row.metadata_json ? parseJson(row.metadata_json) : null
      })).reverse();
    },

    markConversationRead(contactId) {
      return this.updateConversation(contactId, { unread_count: 0 });
    },

    createRelease(payload) {
      const now = isoNow();
      const selectedTargetIds = Array.isArray(payload.selected_target_ids) ? payload.selected_target_ids.map(Number) : [];
      const info = db.prepare(`
        INSERT INTO releases (
          plate, operator_name, driver_name, driver_phone, invoice_number, cargo_description, dock, notes,
          status, destination_mode, notify_driver, notify_targets, selected_target_ids_json, notification_result_json,
          created_at, updated_at, released_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'released', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        normalizePlate(payload.plate),
        payload.operator_name || null,
        payload.driver_name || null,
        payload.driver_phone ? normalizePhone(payload.driver_phone) : null,
        payload.invoice_number || null,
        payload.cargo_description || null,
        payload.dock || null,
        payload.notes || null,
        payload.destination_mode || 'targets',
        payload.notify_driver ? 1 : 0,
        payload.notify_targets ? 1 : 0,
        serialize(selectedTargetIds),
        serialize(payload.notification_result || null),
        now,
        now,
        now
      );
      this.addAuditLog('release.created', 'release', String(info.lastInsertRowid), payload);
      return this.getReleaseById(info.lastInsertRowid);
    },

    updateReleaseNotificationResult(id, result) {
      db.prepare('UPDATE releases SET notification_result_json = ?, updated_at = ? WHERE id = ?').run(serialize(result), isoNow(), id);
      return this.getReleaseById(id);
    },

    completeRelease(id) {
      db.prepare(`
        UPDATE releases
        SET status = 'delivered', completed_at = ?, updated_at = ?
        WHERE id = ?
      `).run(isoNow(), isoNow(), id);
      this.addAuditLog('release.completed', 'release', String(id), {});
      return this.getReleaseById(id);
    },

    getReleaseById(id) {
      return rowToRelease(db.prepare('SELECT * FROM releases WHERE id = ?').get(id));
    },

    getLatestReleaseByPlate(plate) {
      return rowToRelease(db.prepare('SELECT * FROM releases WHERE plate = ? ORDER BY id DESC LIMIT 1').get(normalizePlate(plate)));
    },

    listReleases({ status = 'all', limit = 200 } = {}) {
      const where = status === 'all' ? '' : 'WHERE status = ?';
      const stmt = db.prepare(`SELECT * FROM releases ${where} ORDER BY id DESC LIMIT ?`);
      const rows = status === 'all' ? stmt.all(limit) : stmt.all(status, limit);
      return rows.map(rowToRelease);
    },

    getReleaseStats() {
      const today = new Date().toISOString().slice(0, 10);
      const rows = db.prepare(`
        SELECT status, COUNT(*) AS total
        FROM releases
        WHERE released_at LIKE ? || '%'
        GROUP BY status
      `).all(today);
      const stats = { total_today: 0, released_today: 0, delivered_today: 0, pending_pickup: 0 };
      for (const row of rows) {
        stats.total_today += row.total;
        if (row.status === 'released') stats.released_today += row.total;
        if (row.status === 'delivered') stats.delivered_today += row.total;
      }
      stats.pending_pickup = db.prepare(`SELECT COUNT(*) AS count FROM releases WHERE status = 'released'`).get().count;
      return stats;
    },

    listReleaseTargets({ activeOnly = false } = {}) {
      const sql = activeOnly
        ? 'SELECT * FROM release_targets WHERE active = 1 ORDER BY name ASC'
        : 'SELECT * FROM release_targets ORDER BY active DESC, name ASC';
      return db.prepare(sql).all().map(rowToTarget);
    },

    getReleaseTargetById(id) {
      return rowToTarget(db.prepare('SELECT * FROM release_targets WHERE id = ?').get(id));
    },

    upsertReleaseTarget(payload) {
      const now = isoNow();
      if (payload.id) {
        db.prepare(`
          UPDATE release_targets
          SET name = ?, phone = ?, description = ?, active = ?, receive_release_notifications = ?, updated_at = ?
          WHERE id = ?
        `).run(payload.name, normalizePhone(payload.phone), payload.description || null, payload.active ? 1 : 0, payload.receive_release_notifications ? 1 : 0, now, payload.id);
        this.addAuditLog('release_target.updated', 'release_target', String(payload.id), payload);
        return this.getReleaseTargetById(payload.id);
      }
      const info = db.prepare(`
        INSERT INTO release_targets (name, phone, description, active, receive_release_notifications, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(payload.name, normalizePhone(payload.phone), payload.description || null, payload.active === false ? 0 : 1, payload.receive_release_notifications === false ? 0 : 1, now, now);
      this.addAuditLog('release_target.created', 'release_target', String(info.lastInsertRowid), payload);
      return this.getReleaseTargetById(info.lastInsertRowid);
    },

    deleteReleaseTarget(id) {
      db.prepare('DELETE FROM release_targets WHERE id = ?').run(id);
      this.addAuditLog('release_target.deleted', 'release_target', String(id), {});
      return true;
    },

    addAuditLog(action, entityType, entityId, details = {}) {
      db.prepare(`
        INSERT INTO audit_logs (action, entity_type, entity_id, details_json, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(action, entityType, entityId || null, serialize(details), isoNow());
    },

    listAuditLogs(limit = 100) {
      return db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?').all(limit).map(row => ({
        ...row,
        details: row.details_json ? parseJson(row.details_json) : null
      }));
    },

    getDashboard() {
      return {
        settings: this.getSettings(),
        release_stats: this.getReleaseStats(),
        whatsapp_contacts: db.prepare('SELECT COUNT(*) AS count FROM contacts').get().count,
        messages_total: db.prepare('SELECT COUNT(*) AS count FROM messages').get().count,
        knowledge_total: db.prepare('SELECT COUNT(*) AS count FROM knowledge_items').get().count,
        blocked_contacts: db.prepare('SELECT COUNT(*) AS count FROM contacts WHERE ai_blocked = 1').get().count,
        human_takeover_conversations: db.prepare('SELECT COUNT(*) AS count FROM conversations WHERE human_takeover = 1').get().count,
        unread_conversations: db.prepare('SELECT COUNT(*) AS count FROM conversations WHERE unread_count > 0').get().count,
        recent_releases: this.listReleases({ limit: 10 }),
        recent_contacts: this.listContacts().slice(0, 12)
      };
    }
  };
}

function isoNow() {
  return new Date().toISOString();
}

function normalizePhone(value) {
  if (typeof value !== 'string') return String(value || '').trim();
  const trimmed = value.trim();
  if (trimmed.includes('@c.us') || trimmed.includes('@g.us') || trimmed.includes('@newsletter') || trimmed === 'status@broadcast') {
    return trimmed;
  }
  const digits = trimmed.replace(/\D/g, '');
  return digits ? `${digits}@c.us` : trimmed;
}

function normalizePlate(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

module.exports = createDatabase;
