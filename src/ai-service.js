const config = require('./config');

function createAiService({ db }) {
  async function generateReply({ messageText, phone, displayName }) {
    const settings = db.getSettings();
    const normalizedText = String(messageText || '').trim();
    const contact = db.getOrCreateContact(phone, { display_name: displayName || null });
    const conversation = db.getOrCreateConversation(contact.id);

    if (!settings.aiEnabled) {
      return {
        type: 'skipped',
        reason: 'ai_disabled',
        reply: null
      };
    }

    if (contact.ai_blocked) {
      return { type: 'skipped', reason: 'contact_blocked', reply: null };
    }

    if (contact.human_only || conversation.human_takeover) {
      return { type: 'skipped', reason: 'human_only', reply: null };
    }

    if (settings.aiMode === 'only_allowed' && !contact.ai_allowed) {
      return { type: 'skipped', reason: 'not_allowed', reply: null };
    }

    const humanKeywords = ['humano', 'atendente', 'operador', 'pessoa real', 'falar com alguém', 'ajuda'];
    if (humanKeywords.some(keyword => normalizedText.toLowerCase().includes(keyword))) {
      db.updateConversation(contact.id, { human_takeover: true, status: 'human_handoff' });
      return {
        type: 'handoff',
        reason: 'human_requested',
        reply: settings.humanHandoffMessage
      };
    }

    const plateStatusReply = buildPlateReply(normalizedText, db);
    if (plateStatusReply) {
      return { type: 'business_rule', reason: 'plate_status', reply: plateStatusReply };
    }

    const recentMessages = db.listMessagesByContact(contact.id, 12).map(item => ({
      direction: item.direction,
      body: item.body,
      created_at: item.created_at
    }));

    const knowledge = db.listKnowledgeItems({ activeOnly: true })
      .slice(0, 20)
      .map(item => `- [${item.category}] ${item.title}: ${item.content}`)
      .join('\n');

    const prompt = [
      settings.aiSystemPrompt,
      '',
      `Data/hora atual: ${new Date().toLocaleString('pt-BR')}`,
      `Contato: ${displayName || contact.display_name || phone}`,
      `Número: ${phone}`,
      '',
      'Base de conhecimento ativa:',
      knowledge || '- Nenhuma informação adicional cadastrada.',
      '',
      'Histórico recente:',
      recentMessages.length
        ? recentMessages.map(msg => `${msg.direction === 'inbound' ? 'Cliente' : 'Sistema'}: ${msg.body}`).join('\n')
        : '- Sem histórico.',
      '',
      `Mensagem atual do cliente: ${normalizedText}`,
      '',
      'Instruções finais:',
      '- Responda em no máximo 6 linhas.',
      '- Se a pessoa perguntar algo fora do escopo, oriente com clareza e sem inventar dados.',
      '- Se faltar contexto, peça uma informação objetiva.',
      '- Não use markdown complexo; WhatsApp simples apenas.'
    ].join('\n');

    if (!config.geminiApiKey) {
      return {
        type: 'fallback',
        reason: 'missing_api_key',
        reply: settings.aiFallbackMessage
      };
    }

    try {
      const response = await fetch(`${config.geminiApiBase}/models/${settings.aiModel || config.geminiModel}:generateContent?key=${config.geminiApiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          generationConfig: {
            temperature: Number(settings.aiTemperature || config.geminiTemperature || 0.4)
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: prompt }]
            }
          ]
        })
      });

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('').trim();
      if (!response.ok || !text) {
        return {
          type: 'fallback',
          reason: 'api_error',
          reply: settings.aiFallbackMessage,
          raw: data
        };
      }

      return {
        type: 'ai',
        reason: 'gemini',
        reply: text,
        raw: data
      };
    } catch (error) {
      return {
        type: 'fallback',
        reason: 'exception',
        reply: settings.aiFallbackMessage,
        error: error.message
      };
    }
  }

  return {
    generateReply,
    async testPrompt(messageText) {
      return generateReply({ messageText, phone: '550000000000@c.us', displayName: 'Teste Local' });
    }
  };
}

function buildPlateReply(messageText, db) {
  const plates = extractPlates(messageText);
  if (!plates.length) return null;

  const plate = plates[0];
  const release = db.getLatestReleaseByPlate(plate);
  if (!release) {
    return `Ainda não encontrei uma liberação registrada para a placa ${plate}. Se quiser, me envie novamente a placa ou aguarde a equipe finalizar o processo.`;
  }

  if (release.status === 'released') {
    return [
      `A placa ${release.plate} já está liberada.`,
      release.dock ? `Doca: ${release.dock}.` : null,
      release.invoice_number ? `Nota: ${release.invoice_number}.` : null,
      'Se precisar, posso confirmar outros dados da retirada.'
    ].filter(Boolean).join(' ');
  }

  if (release.status === 'delivered') {
    return `A placa ${release.plate} consta como retirada/entregue no sistema. Se achar que houve erro, peça apoio da expedição.`;
  }

  return `Encontrei o registro mais recente da placa ${release.plate}, mas ele ainda não está em status de liberação final.`;
}

function extractPlates(text) {
  const cleaned = String(text || '').toUpperCase();
  const matches = cleaned.match(/[A-Z]{3}[0-9][A-Z0-9][0-9]{2}|[A-Z]{3}[0-9]{4}/g);
  return matches ? [...new Set(matches.map(item => item.replace(/[^A-Z0-9]/g, '')))] : [];
}

module.exports = createAiService;
