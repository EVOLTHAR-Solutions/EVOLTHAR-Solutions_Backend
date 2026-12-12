# EVOLTHAR Solutions — Backend

Backend serverless para el formulario de contacto del sitio de EVOLTHAR Solutions.
Recibe las consultas, valida los datos y las envía por correo con [Resend](https://resend.com).
Está pensado para desplegarse en **Vercel** sin servidor propio.

## Estructura

```text
api/
├── contact.js   # POST /api/contact: valida y envía la consulta
└── health.js    # GET /api/health: verifica que el backend esté en línea
scripts/
└── dev.js       # Servidor local sin dependencias
.env.example
```

## Requisitos

- Node.js 20 o superior.
- Una cuenta en [Resend](https://resend.com).
- Un dominio verificado en Resend para el remitente (o `onboarding@resend.dev` para pruebas).

## Configuración

1. Crea tu API key en <https://resend.com/api-keys>.
2. Verifica el dominio desde el que se enviarán los correos en <https://resend.com/domains>.
3. Copia el archivo de ejemplo y completa los valores:

```sh
cp .env.example .env
```

```env
RESEND_API_KEY=re_tu_api_key
CONTACT_TO_EMAIL=company@zts.com.mx
CONTACT_FROM_EMAIL=no-reply@tudominio.com
ALLOWED_ORIGINS=http://localhost:4321,https://tu-frontend.vercel.app
```

> Si aún no tienes un dominio verificado, puedes usar
> `CONTACT_FROM_EMAIL=onboarding@resend.dev`. Resend solo permitirá enviar
> al correo de la cuenta con la que creaste la API key.

`CONTACT_TO_EMAIL` acepta varios destinatarios separados por coma.
`ALLOWED_ORIGINS` acepta varios dominios separados por coma. Usa `*` solo para pruebas.

## Desarrollo local

```sh
npm run dev
```

La API quedará disponible en `http://localhost:3000/api/contact`.

También puedes usar la CLI de Vercel:

```sh
npm run dev:vercel
```

### Probar el endpoint

Con el servidor local corriendo:

```sh
curl -X POST http://localhost:3000/api/contact \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Ana Pérez",
    "email": "ana@example.com",
    "company": "Acme",
    "solution": "Sitio web",
    "budget": "$25,000–$75,000 MXN",
    "timeline": "En 1–3 meses",
    "message": "Quiero una página para mi negocio.",
    "consent": true,
    "startedAt": 1700000000000
  }'
```

Respuesta correcta:

```json
{ "ok": true }
```

> `startedAt` es la marca de tiempo en milisegundos de cuando se abrió el
> formulario. Se usa junto con el campo oculto `bot-field` para filtrar bots.

## Despliegue en Vercel

1. Instala la CLI si aún no la tienes:

```sh
npm install -g vercel
```

2. Desde esta carpeta, vincula el proyecto:

```sh
vercel
```

3. Configura las variables de entorno en Vercel (Production, Preview y Development):

```sh
vercel env add RESEND_API_KEY
vercel env add CONTACT_TO_EMAIL
vercel env add CONTACT_FROM_EMAIL
vercel env add ALLOWED_ORIGINS
```

También puedes hacerlo desde **Project Settings → Environment Variables** en el panel de Vercel.

4. Despliega a producción:

```sh
vercel --prod
```

La URL del formulario quedará así:

```text
https://<tu-proyecto>.vercel.app/api/contact
```

5. Configura esa URL en el frontend como `PUBLIC_CONTACT_API_URL` y vuelve a desplegar el frontend.

### Dominios de Vercel

Si usas dominios de producción y preview del frontend, agrega cada uno a `ALLOWED_ORIGINS`, por ejemplo:

```env
ALLOWED_ORIGINS=https://evolthar-solutions.vercel.app,https://evolthar-solutions-git-main-tu-usuario.vercel.app
```

## Respuestas de la API

| Código | Significado |
| --- | --- |
| `200` | Consulta enviada correctamente. |
| `400` | Faltan campos obligatorios o la solicitud no es válida. |
| `403` | El origen del frontend no está permitido. |
| `405` | Método distinto de `POST` u `OPTIONS`. |
| `413` | La solicitud supera el tamaño permitido. |
| `502` | Resend rechazó o no pudo enviar el correo. |
| `503` | Faltan variables de entorno en el backend. |
