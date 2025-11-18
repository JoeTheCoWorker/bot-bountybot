#!/bin/bash
# Script to start ngrok tunnel for webhook

echo "🚀 Starting ngrok tunnel on port 5123..."
echo "📡 Your webhook URL will be: https://<ngrok-url>/webhook"
echo ""
echo "Once ngrok starts, copy the HTTPS URL and add '/webhook' to it"
echo "Example: https://abc123.ngrok-free.app/webhook"
echo ""
echo "Press Ctrl+C to stop ngrok"
echo ""

ngrok http 5123

