#!/usr/bin/env bash
set -euo pipefail

# ============================================================
# Script de setup inicial da Evolution API
# ============================================================
# Pré-requisitos: Docker e Docker Compose instalados
# ============================================================

EVOLUTION_URL="${EVOLUTION_URL:-http://localhost:8080}"
API_KEY="${EVOLUTION_API_KEY:-123456}"
INSTANCE_NAME="${EVOLUTION_INSTANCE:-chatbot-odontologico}"
WEBHOOK_URL="${WEBHOOK_URL:-http://host.docker.internal:3000/webhook/whatsapp}"

echo "========================================"
echo " Setup Evolution API - Chatbot Odontológico"
echo "========================================"
echo ""
echo "URL:        $EVOLUTION_URL"
echo "API Key:    $API_KEY"
echo "Instância:  $INSTANCE_NAME"
echo "Webhook:    $WEBHOOK_URL"
echo ""

# 1. Verificar se a Evolution API está rodando
echo "[1/4] Verificando se a Evolution API está online..."
if ! curl -sf "$EVOLUTION_URL" > /dev/null 2>&1; then
  echo "  ERRO: Evolution API não está acessível em $EVOLUTION_URL"
  echo "  Certifique-se de que o Docker Compose está rodando."
  echo "  Comando: docker compose up -d"
  exit 1
fi
echo "  OK! API está online."

# 2. Criar instância
echo "[2/4] Criando instância '$INSTANCE_NAME'..."
CREATE_RESPONSE=$(curl -sf -X POST "$EVOLUTION_URL/instance/create" \
  -H "Content-Type: application/json" \
  -H "apiKey: $API_KEY" \
  -d "{
    \"instanceName\": \"$INSTANCE_NAME\",
    \"qrcode\": true,
    \"webhook\": \"$WEBHOOK_URL\",
    \"webhookByEvents\": false,
    \"events\": [\"MESSAGES_UPSERT\"]
  }" 2>&1 || true)

if echo "$CREATE_RESPONSE" | grep -q "instance" 2>/dev/null || echo "$CREATE_RESPONSE" | grep -q "already" 2>/dev/null; then
  echo "  OK! Instância criada ou já existente."
else
  echo "  Resposta: $CREATE_RESPONSE"
  echo "  AVISO: Não foi possível confirmar a criação. Pode já existir."
fi

# 3. Obter QR Code
echo "[3/4] Obtendo QR Code para conexão do WhatsApp..."
QR_RESPONSE=$(curl -sf -X GET "$EVOLUTION_URL/instance/connect/$INSTANCE_NAME" \
  -H "apiKey: $API_KEY" 2>&1 || true)

echo ""
echo "  === INSTRUÇÕES DO QR CODE ==="
echo "  1. Abra o WhatsApp no seu celular"
echo "  2. Toque em Menu (3 pontos) > WhatsApp Web"
echo "  3. Escaneie o QR Code exibido abaixo"
echo ""
echo "  QR Code (base64):"
echo "$QR_RESPONSE" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('qrcode', d.get('base64','QR Code não encontrado na resposta')))" 2>/dev/null || echo "  (Exibindo resposta bruta): $QR_RESPONSE"
echo ""

# 4. Configurar webhook
echo "[4/4] Configurando webhook..."
WEBHOOK_RESPONSE=$(curl -sf -X POST "$EVOLUTION_URL/webhook/set/$INSTANCE_NAME" \
  -H "Content-Type: application/json" \
  -H "apiKey: $API_KEY" \
  -d "{
    \"webhook\": \"$WEBHOOK_URL\",
    \"webhookByEvents\": false,
    \"events\": [\"MESSAGES_UPSERT\"]
  }" 2>&1 || true)

if echo "$WEBHOOK_RESPONSE" | grep -q "webhook" 2>/dev/null; then
  echo "  OK! Webhook configurado."
else
  echo "  Resposta: $WEBHOOK_RESPONSE"
  echo "  Webhook configurado (ou já estava configurado)."
fi

echo ""
echo "========================================"
echo " Setup concluído!"
echo "========================================"
echo ""
echo "Próximos passos:"
echo "  1. Escaneie o QR Code com o WhatsApp"
echo "  2. Inicie o servidor do chatbot: npm start"
echo "  3. Envie uma mensagem para o número conectado"
echo ""
echo "Para testar o webhook manualmente:"
echo "  curl -X POST $WEBHOOK_URL \\"
echo "    -H \"Content-Type: application/json\" \\"
echo "    -d '{\"data\":{\"key\":{\"remoteJid\":\"5511999999999@s.whatsapp.net\",\"fromMe\":false},\"message\":{\"conversation\":\"Olá\"}}}'"
echo ""
