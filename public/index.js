const noticeEl = document.getElementById('notice');
const targetListEl = document.getElementById('targetList');
const releaseRowsEl = document.getElementById('releaseRows');
const waStatusEl = document.getElementById('waStatus');
const kpiPendingEl = document.getElementById('kpiPending');
const kpiTodayEl = document.getElementById('kpiToday');
const releaseForm = document.getElementById('releaseForm');
const clearFormBtn = document.getElementById('clearFormBtn');

function showNotice(message, type = 'info') {
  noticeEl.className = `notice show ${type}`;
  noticeEl.textContent = message;
  setTimeout(() => noticeEl.classList.remove('show'), 4500);
}

function normalizeStatusBadge(whatsapp) {
  if (whatsapp.ready) return ['badge online', 'WhatsApp pronto'];
  if (whatsapp.state === 'qr_required') return ['badge warn', 'WhatsApp aguardando QR'];
  if (whatsapp.state === 'simulated') return ['badge info', 'WhatsApp em modo simulado'];
  return ['badge danger', whatsapp.info || 'WhatsApp offline'];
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

async function loadBootstrap() {
  const data = await api('/api/bootstrap');
  releaseForm.operator_name.value = data.defaults.operator_name || '';
  renderTargets(data.release_targets || []);
}

function renderTargets(items) {
  targetListEl.innerHTML = '';
  if (!items.length) {
    targetListEl.innerHTML = '<div class="small">Nenhum destino cadastrado ainda. Cadastre no painel ADM.</div>';
    return;
  }
  items.forEach(item => {
    const label = document.createElement('label');
    label.className = 'checkbox-item';
    label.innerHTML = `
      <input type="checkbox" name="selected_target_ids" value="${item.id}" ${item.receive_release_notifications ? 'checked' : ''} />
      <div>
        <strong>${item.name}</strong>
        <div class="small">${item.phone}${item.description ? ` • ${item.description}` : ''}</div>
      </div>
    `;
    targetListEl.appendChild(label);
  });
}

function renderReleaseRows(items) {
  releaseRowsEl.innerHTML = '';
  const pending = items.filter(item => item.status === 'released');
  kpiPendingEl.textContent = pending.length;
  if (!pending.length) {
    releaseRowsEl.innerHTML = '<tr><td colspan="5" class="small">Nenhuma placa aguardando retirada.</td></tr>';
    return;
  }
  pending.forEach(item => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${item.plate}</strong><div class="small">${item.invoice_number || 'Sem NF'}</div></td>
      <td>${item.driver_name || 'Não informado'}<div class="small">${item.driver_phone || ''}</div></td>
      <td>${item.dock || '-'}</td>
      <td><span class="tag warn">Aguardando retirada</span></td>
      <td><button class="primary" data-complete="${item.id}">Confirmar retirada</button></td>
    `;
    releaseRowsEl.appendChild(tr);
  });
}

async function refreshData() {
  const [dashboard, releases, whatsapp] = await Promise.all([
    api('/api/dashboard'),
    api('/api/releases'),
    api('/api/whatsapp/status')
  ]);
  kpiTodayEl.textContent = dashboard.dashboard.release_stats.total_today;
  renderReleaseRows(releases.items || []);
  const [klass, text] = normalizeStatusBadge(whatsapp.whatsapp);
  waStatusEl.className = klass;
  waStatusEl.textContent = text;
}

releaseForm.addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(releaseForm);
  const payload = {
    plate: form.get('plate'),
    operator_name: form.get('operator_name'),
    driver_name: form.get('driver_name'),
    driver_phone: form.get('driver_phone'),
    invoice_number: form.get('invoice_number'),
    cargo_description: form.get('cargo_description'),
    dock: form.get('dock'),
    notes: form.get('notes'),
    notify_driver: form.get('notify_driver') === 'on',
    notify_targets: form.get('notify_targets') === 'on',
    selected_target_ids: form.getAll('selected_target_ids').map(Number),
    destination_mode: 'custom'
  };

  try {
    const result = await api('/api/releases', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    const successCount = (result.notifications || []).filter(item => item.ok).length;
    showNotice(`Placa ${result.release.plate} liberada com sucesso. ${successCount} notificação(ões) enviadas.`, 'success');
    releaseForm.reset();
    await loadBootstrap();
    await refreshData();
  } catch (error) {
    showNotice(error.message, 'error');
  }
});

releaseRowsEl.addEventListener('click', async event => {
  const releaseId = event.target.getAttribute('data-complete');
  if (!releaseId) return;
  try {
    await api(`/api/releases/${releaseId}/complete`, { method: 'PATCH' });
    showNotice('Retirada confirmada.', 'success');
    await refreshData();
  } catch (error) {
    showNotice(error.message, 'error');
  }
});

clearFormBtn.addEventListener('click', () => releaseForm.reset());

(async function init() {
  try {
    await loadBootstrap();
    await refreshData();
    setInterval(refreshData, 5000);
  } catch (error) {
    showNotice(error.message, 'error');
  }
})();
