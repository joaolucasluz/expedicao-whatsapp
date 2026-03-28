const path = require('path');

module.exports = {
  port: Number(process.env.PORT || 3000),
  baseUrl: process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`,
  companyName: process.env.COMPANY_NAME || 'Expedicao Demo',
  defaultOperatorName: process.env.DEFAULT_OPERATOR_NAME || 'Operador',
  databasePath: path.resolve(process.cwd(), process.env.DATABASE_PATH || './storage/app.db'),
  enableWhatsApp: process.env.ENABLE_WHATSAPP !== 'false',
  simulateWhatsApp: process.env.WHATSAPP_SIMULATE === 'true',
  whatsappSessionPath: process.env.WHATSAPP_SESSION_PATH || './storage/.wwebjs_auth',
  whatsappClientId: process.env.WHATSAPP_CLIENT_ID || 'expedicao-demo',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  geminiApiBase: process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com/v1beta',
  geminiTemperature: Number(process.env.GEMINI_TEMPERATURE || 0.4)
};
