# Chatbot de Revive Tech (Cloudflare Worker)

`worker.js` recibe los mensajes del chat de la web y responde con IA gratuita:

1. **Cloudflare Workers AI** (binding `AI`), modelo por defecto `@cf/meta/llama-3.3-70b-instruct-fp8-fast`.
2. **Groq** de reserva (secreto `GROQ_API_KEY`), modelo por defecto `openai/gpt-oss-120b`.

Si los dos fallan o se acaba el cupo gratuito diario, responde `unavailable` y la web muestra un aviso. Nunca genera coste en planes gratuitos.

Variables opcionales: `CF_MODEL`, `GROQ_MODEL`, `ALLOWED_ORIGINS`, `CONTACT_INFO`.
La web activa el chat cuando `chatEndpoint` en `js/config.js` tiene la URL del Worker.
