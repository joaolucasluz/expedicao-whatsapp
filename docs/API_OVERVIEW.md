# Visão geral da API

## Saúde e bootstrap
- `GET /api/health`
- `GET /api/bootstrap`
- `GET /api/dashboard`
- `GET /api/whatsapp/status`

## Configurações
- `GET /api/settings`
- `PUT /api/settings`

## Liberações
- `GET /api/releases`
- `POST /api/releases`
- `PATCH /api/releases/:id/complete`

## Destinos da automação
- `GET /api/release-targets`
- `POST /api/release-targets`
- `PUT /api/release-targets/:id`
- `DELETE /api/release-targets/:id`

## Conhecimento da IA
- `GET /api/knowledge`
- `POST /api/knowledge`
- `PUT /api/knowledge/:id`
- `DELETE /api/knowledge/:id`

## Contatos e mensagens
- `GET /api/contacts`
- `PUT /api/contacts/:id`
- `GET /api/contacts/:id/messages`
- `POST /api/messages/send`
- `POST /api/messages/simulate-inbound`

## Auditoria
- `GET /api/audit`

## Teste da IA
- `POST /api/ai/test`
