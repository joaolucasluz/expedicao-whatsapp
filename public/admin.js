const state = {
  dashboard: null,
  settings: null,
  contacts: [],
  knowledge: [],
  targets: [],
  audit: []
};

const adminNoticeEl = document.getElementById('adminNotice');
const adminWaStatusEl = document.getElementById('adminWaStatus');
const recentReleaseRowsEl = document.getElementById('recentReleaseRows');
const intelligenceSummaryEl = document.getElementById('intelligenceSummary');
const contactRowsEl = document.getElementById('contactRows');
const messageContactSelectEl = document.getElementById('messageContactSelect');
const messageMetaEl = document.getElementById('messageMeta');
const messageListEl = document.getElementById('messageList');
const knowledgeRowsEl = document.getElementById('knowledgeRows');
const targetRowsEl = document.getElementById('targetRows');
const auditRowsEl = document.getElementById('auditRows');
const settingsTechInfoEl = document.getElementById('settingsTechInfo');

function showAdminNotice(message, type = 'info') {
  adminNoticeEl.className = `notice show ${type}`;
  adminNoticeEl.textContent = message;
  setTimeout(() => adminNoticeEl.classList.remove('show'), 4500);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Erro de API');
  return data;
}

function normalizeStatusBadge(whatsapp) {
  if (whatsapp.ready) return ['badge online', 'WhatsApp pronto'];
  if (whatsapp.state === 'qr_required') return ['badge warn', 'WhatsApp aguardando QR'];
  if (whatsapp.state === 'simulated') return ['badge info', 'WhatsApp simulado'];
  return ['badge danger', whatsapp.info || 'WhatsApp offline'];
}

function fillSelectBoolean(select, value) {
  select.value = value ? 'true' : 'false';
}

function renderOverview() {
  const d = state.dashboard;
  if (!d) return;

  document.getElementById('admKpiToday').textContent = d.release_stats.total_today;
  document.getElementById('admKpiPending').textContent = d.release_stats.pending_pickup;
  document.getElementById('admKpiContacts').textContent = d.whatsapp_contacts;
  document.getElementById('admKpiUnread').textContent = d.unread_conversations;

  recentReleaseRowsEl.innerHTML = '';
  const recent = d.recent_releases || [];
  if (!recent.length) {
    recentReleaseRowsEl.innerHTML = '<tr><td colspan="5" class="small">Sem liberações ainda.</td></tr>';
  } else {
    recent.forEach(item => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${item.plate}</strong><div class="small">${item.invoice_number || 'Sem NF'}</div></td>
        <td>${item.status === 'released' ? '<span class="tag warn">Liberada</span>' : '<span class="tag ok">Entregue</span>'}</td>
        <td>${item.driver_name || 'Não informado'}</td>
        <td>${item.dock || '-'}</td>
        <td>${new Date(item.updated_at).toLocaleString('pt-BR')}</td>
      `;
      recentReleaseRowsEl.appendChild(tr);
    });
  }

  intelligenceSummaryEl.innerHTML = `
    <p><strong>IA global:</strong> ${state.settings.aiEnabled ? 'ligada' : 'desligada'}</p>
    <p><strong>Modo:</strong> ${state.settings.aiMode === 'all' ? 'responde todos' : 'responde apenas contatos permitidos'}</p>
    <p><strong>Contatos bloqueados:</strong> ${d.blocked_contacts}</p>
    <p><strong>Conversas em takeover humano:</strong> ${d.human_takeover_conversations}</p>
    <p><strong>Itens ensinados à IA:</strong> ${d.knowledge_total}</p>
    <p><strong>Mensagens registradas:</strong> ${d.messages_total}</p>
  `;
}

function renderContacts() {
  contactRowsEl.innerHTML = '';
  messageContactSelectEl.innerHTML = '<option value="">Selecione...</option>';
  state.contacts.forEach(contact => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <strong>${contact.display_name || 'Sem nome'}</strong>
        <div class="small">${contact.phone}</div>
      </td>
      <td>${contact.last_message_at ? new Date(contact.last_message_at).toLocaleString('pt-BR') : '-'}</td>
      <td>${contact.ai_allowed ? '<span class="tag ok">Sim</span>' : '<span class="tag">Não</span>'}</td>
      <td>${contact.ai_blocked ? '<span class="tag danger">Sim</span>' : '<span class="tag ok">Não</span>'}</td>
      <td>${contact.human_only ? '<span class="tag warn">Sim</span>' : '<span class="tag ok">Não</span>'}</td>
      <td>
        <div class="actions">
          <button class="ghost" data-action="toggle-ai-allowed" data-id="${contact.id}">${contact.ai_allowed ? 'Revogar IA' : 'Permitir IA'}</button>
          <button class="ghost" data-action="toggle-block" data-id="${contact.id}">${contact.ai_blocked ? 'Desbloquear' : 'Bloquear'}</button>
          <button class="ghost" data-action="toggle-human" data-id="${contact.id}">${contact.human_only ? 'Liberar auto' : 'Somente humano'}</button>
        </div>
      </td>
    `;
    contactRowsEl.appendChild(tr);

    const option = document.createElement('option');
    option.value = contact.id;
    option.textContent = `${contact.display_name || contact.phone} • ${contact.phone}`;
    messageContactSelectEl.appendChild(option);
  });
}

function renderKnowledge() {
  knowledgeRowsEl.innerHTML = '';
  state.knowledge.forEach(item => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${item.title}</strong><div class="small">${item.content.slice(0, 90)}...</div></td>
      <td>${item.category}</td>
      <td>${item.priority}</td>
      <td>${item.active ? '<span class="tag ok">Ativo</span>' : '<span class="tag">Inativo</span>'}</td>
      <td>
        <div class="actions">
          <button class="ghost" data-edit-knowledge="${item.id}">Editar</button>
          <button class="danger" data-delete-knowledge="${item.id}">Excluir</button>
        </div>
      </td>
    `;
    knowledgeRowsEl.appendChild(tr);
  });
}

function renderTargets() {
  targetRowsEl.innerHTML = '';
  state.targets.forEach(item => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${item.name}</strong><div class="small">${item.description || ''}</div></td>
      <td>${item.phone}</td>
      <td>${item.active ? '<span class="tag ok">Ativo</span>' : '<span class="tag">Inativo</span>'}</td>
      <td>${item.receive_release_notifications ? '<span class="tag ok">Sim</span>' : '<span class="tag">Não</span>'}</td>
      <td>
        <div class="actions">
          <button class="ghost" data-edit-target="${item.id}">Editar</button>
          <button class="danger" data-delete-target="${item.id}">Excluir</button>
        </div>
      </td>
    `;
    targetRowsEl.appendChild(tr);
  });
}

function renderAudit() {
  auditRowsEl.innerHTML = '';
  state.audit.forEach(item => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${new Date(item.created_at).toLocaleString('pt-BR')}</td>
      <td>${item.action}</td>
      <td>${item.entity_type} ${item.entity_id || ''}</td>
      <td><pre style="white-space:pre-wrap; margin:0; color:#cfd8f6;">${JSON.stringify(item.details || {}, null, 2)}</pre></td>
    `;
    auditRowsEl.appendChild(tr);
  });
}

function renderSettingsForm() {
  const form = document.getElementById('settingsForm');
  if (!state.settings) return;
  Object.keys(state.settings).forEach(key => {
    if (!form[key]) return;
    const field = form[key];
    if (field.tagName === 'SELECT') {
      if (field.name === 'aiMode') field.value = state.settings[key];
      else fillSelectBoolean(field, state.settings[key]);
    } else {
      field.value = state.settings[key] ?? '';
    }
  });
}

function renderTechnicalInfo(whatsapp) {
  settingsTechInfoEl.innerHTML = `
    <p><strong>WhatsApp:</strong> ${whatsapp.info}</p>
    <p><strong>State:</strong> ${whatsapp.state}</p>
    <p><strong>Ready:</strong> ${whatsapp.ready ? 'sim' : 'não'}</p>
    <p><strong>Simulação:</strong> ${whatsapp.simulate ? 'sim' : 'não'}</p>
    <p><strong>Último ready:</strong> ${whatsapp.last_ready_at || '-'}</p>
    <p><strong>Último QR:</strong> ${whatsapp.last_qr_at || '-'}</p>
  `;
}

async function refreshAll() {
  const [dashboardRes, contactsRes, knowledgeRes, targetsRes, settingsRes, auditRes, waRes] = await Promise.all([
    api('/api/dashboard'),
    api('/api/contacts'),
    api('/api/knowledge'),
    api('/api/release-targets'),
    api('/api/settings'),
    api('/api/audit'),
    api('/api/whatsapp/status')
  ]);

  state.dashboard = dashboardRes.dashboard;
  state.contacts = contactsRes.items;
  state.knowledge = knowledgeRes.items;
  state.targets = targetsRes.items;
  state.settings = settingsRes.settings;
  state.audit = auditRes.items;

  const [klass, text] = normalizeStatusBadge(waRes.whatsapp);
  adminWaStatusEl.className = klass;
  adminWaStatusEl.textContent = text;

  renderOverview();
  renderContacts();
  renderKnowledge();
  renderTargets();
  renderAudit();
  renderSettingsForm();
  renderTechnicalInfo(waRes.whatsapp);
}

function switchTab(tab) {
  document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tab));
  document.querySelectorAll('.tab-content').forEach(panel => panel.classList.toggle('active', panel.id === `tab-${tab}`));
}

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.getElementById('refreshAllBtn').addEventListener('click', async () => {
  try {
    await refreshAll();
    showAdminNotice('Painel atualizado.', 'success');
  } catch (error) {
    showAdminNotice(error.message, 'error');
  }
});

document.getElementById('runAiTestBtn').addEventListener('click', async () => {
  try {
    const text = document.getElementById('aiTestInput').value.trim();
    const result = await api('/api/ai/test', { method: 'POST', body: JSON.stringify({ text }) });
    document.getElementById('aiTestResult').textContent = result.result.reply || JSON.stringify(result.result, null, 2);
  } catch (error) {
    showAdminNotice(error.message, 'error');
  }
});

contactRowsEl.addEventListener('click', async event => {
  const action = event.target.getAttribute('data-action');
  const id = Number(event.target.getAttribute('data-id'));
  if (!action || !id) return;
  const contact = state.contacts.find(item => item.id === id);
  if (!contact) return;

  let payload = {};
  if (action === 'toggle-ai-allowed') payload.ai_allowed = !contact.ai_allowed;
  if (action === 'toggle-block') payload.ai_blocked = !contact.ai_blocked;
  if (action === 'toggle-human') payload.human_only = !contact.human_only;

  try {
    await api(`/api/contacts/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    await refreshAll();
    showAdminNotice('Contato atualizado.', 'success');
  } catch (error) {
    showAdminNotice(error.message, 'error');
  }
});

document.getElementById('loadMessagesBtn').addEventListener('click', async () => {
  const contactId = messageContactSelectEl.value;
  if (!contactId) return showAdminNotice('Selecione um contato.', 'error');
  try {
    const result = await api(`/api/contacts/${contactId}/messages`);
    const contact = result.contact;
    messageMetaEl.innerHTML = `<strong>${contact.display_name || 'Sem nome'}</strong> • ${contact.phone}`;
    messageListEl.innerHTML = '';
    result.items.forEach(msg => {
      const div = document.createElement('div');
      div.className = `message ${msg.direction}`;
      div.innerHTML = `${(msg.body || '').replace(/\n/g, '<br>')}<small>${new Date(msg.created_at).toLocaleString('pt-BR')} • ${msg.direction}</small>`;
      messageListEl.appendChild(div);
    });
  } catch (error) {
    showAdminNotice(error.message, 'error');
  }
});

document.getElementById('manualSendBtn').addEventListener('click', async () => {
  try {
    await api('/api/messages/send', {
      method: 'POST',
      body: JSON.stringify({
        phone: document.getElementById('manualPhone').value,
        text: document.getElementById('manualText').value
      })
    });
    showAdminNotice('Mensagem enviada.', 'success');
    await refreshAll();
  } catch (error) {
    showAdminNotice(error.message, 'error');
  }
});

document.getElementById('simulateBtn').addEventListener('click', async () => {
  try {
    await api('/api/messages/simulate-inbound', {
      method: 'POST',
      body: JSON.stringify({
        display_name: document.getElementById('simName').value,
        phone: document.getElementById('simPhone').value,
        text: document.getElementById('simText').value
      })
    });
    showAdminNotice('Mensagem simulada processada.', 'success');
    await refreshAll();
  } catch (error) {
    showAdminNotice(error.message, 'error');
  }
});

const knowledgeForm = document.getElementById('knowledgeForm');
knowledgeForm.addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(knowledgeForm);
  const payload = {
    title: form.get('title'),
    category: form.get('category'),
    priority: Number(form.get('priority') || 1),
    active: form.get('active') === 'true',
    content: form.get('content')
  };
  const id = form.get('id');
  try {
    await api(id ? `/api/knowledge/${id}` : '/api/knowledge', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload)
    });
    knowledgeForm.reset();
    knowledgeForm.querySelector('[name=id]').value = '';
    await refreshAll();
    showAdminNotice('Conhecimento salvo.', 'success');
  } catch (error) {
    showAdminNotice(error.message, 'error');
  }
});

document.getElementById('clearKnowledgeBtn').addEventListener('click', () => { knowledgeForm.reset(); knowledgeForm.querySelector('[name=id]').value = ''; });

knowledgeRowsEl.addEventListener('click', async event => {
  const editId = event.target.getAttribute('data-edit-knowledge');
  const deleteId = event.target.getAttribute('data-delete-knowledge');
  if (editId) {
    const item = state.knowledge.find(entry => entry.id === Number(editId));
    if (!item) return;
    knowledgeForm.querySelector('[name=id]').value = item.id;
    knowledgeForm.title.value = item.title;
    knowledgeForm.category.value = item.category;
    knowledgeForm.priority.value = item.priority;
    knowledgeForm.active.value = item.active ? 'true' : 'false';
    knowledgeForm.content.value = item.content;
    switchTab('knowledge');
    return;
  }
  if (deleteId) {
    try {
      await api(`/api/knowledge/${deleteId}`, { method: 'DELETE' });
      await refreshAll();
      showAdminNotice('Conhecimento removido.', 'success');
    } catch (error) {
      showAdminNotice(error.message, 'error');
    }
  }
});

const targetForm = document.getElementById('targetForm');
targetForm.addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(targetForm);
  const payload = {
    name: form.get('name'),
    phone: form.get('phone'),
    description: form.get('description'),
    active: form.get('active') === 'true',
    receive_release_notifications: form.get('receive_release_notifications') === 'true'
  };
  const id = form.get('id');
  try {
    await api(id ? `/api/release-targets/${id}` : '/api/release-targets', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload)
    });
    targetForm.reset();
    targetForm.querySelector('[name=id]').value = '';
    await refreshAll();
    showAdminNotice('Destino salvo.', 'success');
  } catch (error) {
    showAdminNotice(error.message, 'error');
  }
});

document.getElementById('clearTargetBtn').addEventListener('click', () => { targetForm.reset(); targetForm.querySelector('[name=id]').value = ''; });

targetRowsEl.addEventListener('click', async event => {
  const editId = event.target.getAttribute('data-edit-target');
  const deleteId = event.target.getAttribute('data-delete-target');
  if (editId) {
    const item = state.targets.find(entry => entry.id === Number(editId));
    if (!item) return;
    targetForm.querySelector('[name=id]').value = item.id;
    targetForm.name.value = item.name;
    targetForm.phone.value = item.phone;
    targetForm.description.value = item.description || '';
    targetForm.active.value = item.active ? 'true' : 'false';
    targetForm.receive_release_notifications.value = item.receive_release_notifications ? 'true' : 'false';
    switchTab('automation');
    return;
  }
  if (deleteId) {
    try {
      await api(`/api/release-targets/${deleteId}`, { method: 'DELETE' });
      await refreshAll();
      showAdminNotice('Destino removido.', 'success');
    } catch (error) {
      showAdminNotice(error.message, 'error');
    }
  }
});

const settingsForm = document.getElementById('settingsForm');
settingsForm.addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(settingsForm);
  const payload = {};
  for (const [key, value] of form.entries()) {
    if (value === 'true') payload[key] = true;
    else if (value === 'false') payload[key] = false;
    else if (key === 'aiTemperature') payload[key] = Number(value);
    else payload[key] = value;
  }
  try {
    await api('/api/settings', { method: 'PUT', body: JSON.stringify(payload) });
    await refreshAll();
    showAdminNotice('Configurações salvas.', 'success');
  } catch (error) {
    showAdminNotice(error.message, 'error');
  }
});

(async function init() {
  try {
    await refreshAll();
    setInterval(refreshAll, 7000);
  } catch (error) {
    showAdminNotice(error.message, 'error');
  }
})();
