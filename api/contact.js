const RESEND_ENDPOINT = "https://api.resend.com/emails";
const DEFAULT_TO_EMAIL = "company@zts.com.mx";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_BODY_BYTES = 20 * 1024;
const MIN_FORM_TIME_MS = 2_500;
const MAX_FORM_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SINGLE_LINE = /[\r\n]+/g;

function getAllowedOrigins() {
  return (process.env.ALLOWED_ORIGINS || "*")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function configureCors(req, res, allowedOrigins) {
  const origin = req.headers.origin;
  const allowAnyOrigin = allowedOrigins.includes("*");
  const originAllowed = allowAnyOrigin || (origin && allowedOrigins.includes(origin));

  if (originAllowed) {
    res.setHeader("Access-Control-Allow-Origin", allowAnyOrigin ? "*" : origin);
    if (!allowAnyOrigin) res.setHeader("Vary", "Origin");
  }

  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Max-Age", "86400");

  return Boolean(originAllowed);
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function isTruthy(value) {
  return value === true || value === "true" || value === "on" || value === "1";
}

function parseRawBody(raw, contentType) {
  if (!raw) return {};

  if (contentType.includes("application/json") || raw.trimStart().startsWith("{")) {
    return JSON.parse(raw);
  }

  return Object.fromEntries(new URLSearchParams(raw));
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "string" || Buffer.isBuffer(req.body)) {
      return parseRawBody(req.body.toString(), req.headers["content-type"] || "");
    }
    if (typeof req.body === "object") return req.body;
  }

  const chunks = [];
  let size = 0;

  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error("BODY_TOO_LARGE");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  return parseRawBody(
    Buffer.concat(chunks).toString("utf8"),
    req.headers["content-type"] || "",
  );
}

function buildEmailText(data) {
  return [
    "Nueva consulta desde el sitio web",
    "",
    `Nombre: ${data.name}`,
    `Correo: ${data.email}`,
    `Empresa o proyecto: ${data.company || "No indicado"}`,
    `Solución de interés: ${data.solution}`,
    `Presupuesto estimado: ${data.budget || "No indicado"}`,
    `Fecha deseada: ${data.timeline || "No indicada"}`,
    "",
    "Mensaje:",
    data.message,
    "",
    `Recibido: ${new Date().toISOString()}`,
  ].join("\n");
}

export default async function handler(req, res) {
  const allowedOrigins = getAllowedOrigins();
  const originAllowed = configureCors(req, res, allowedOrigins);

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    sendJson(res, 405, { ok: false, error: "Método no permitido." });
    return;
  }

  if (req.headers.origin && !originAllowed) {
    sendJson(res, 403, { ok: false, error: "Origen no permitido." });
    return;
  }

  let body;

  try {
    body = await readBody(req);
  } catch (error) {
    if (error.statusCode === 413) {
      sendJson(res, 413, { ok: false, error: "La solicitud es demasiado grande." });
      return;
    }
    sendJson(res, 400, { ok: false, error: "El cuerpo de la solicitud no es válido." });
    return;
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    sendJson(res, 400, { ok: false, error: "El cuerpo de la solicitud no es válido." });
    return;
  }

  // Honeypot: un humano no debería llenar este campo.
  if (cleanText(body["bot-field"], 200)) {
    sendJson(res, 200, { ok: true });
    return;
  }

  const startedAt = Number(body.startedAt);
  if (Number.isFinite(startedAt) && startedAt > 0) {
    const elapsed = Date.now() - startedAt;
    if (elapsed < MIN_FORM_TIME_MS || elapsed > MAX_FORM_AGE_MS) {
      sendJson(res, 400, { ok: false, error: "La solicitud no es válida." });
      return;
    }
  }

  const data = {
    name: cleanText(body.name, 120),
    email: cleanText(body.email, 200).toLowerCase(),
    company: cleanText(body.company, 160),
    solution: cleanText(body.solution, 120),
    budget: cleanText(body.budget, 120),
    timeline: cleanText(body.timeline, 120),
    message: cleanText(body.message, 5_000),
  };
  const consent = isTruthy(body.consent);

  const invalidFields = [];

  if (!data.name) invalidFields.push("name");
  if (!EMAIL_PATTERN.test(data.email)) invalidFields.push("email");
  if (!data.solution) invalidFields.push("solution");
  if (!data.message) invalidFields.push("message");
  if (!consent) invalidFields.push("consent");

  if (invalidFields.length > 0) {
    sendJson(res, 400, {
      ok: false,
      error: "Revisa los campos obligatorios.",
      fields: invalidFields,
    });
    return;
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.CONTACT_FROM_EMAIL?.trim();
  const recipients = (process.env.CONTACT_TO_EMAIL || DEFAULT_TO_EMAIL)
    .split(",")
    .map((email) => email.trim())
    .filter(Boolean);

  if (!apiKey || !from || recipients.length === 0) {
    console.error(
      "[contact] Faltan variables de entorno: RESEND_API_KEY, CONTACT_FROM_EMAIL o CONTACT_TO_EMAIL.",
    );
    sendJson(res, 503, {
      ok: false,
      error: "El formulario no está configurado. Intenta más tarde.",
    });
    return;
  }

  try {
    const subjectName = data.name.replace(SINGLE_LINE, " ");
    const subjectSolution = data.solution.replace(SINGLE_LINE, " ");

    const resendResponse = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: recipients,
        reply_to: data.email,
        subject: `Nueva consulta web: ${subjectSolution} — ${subjectName}`,
        text: buildEmailText(data),
      }),
      signal: AbortSignal.timeout(8_000),
    });

    if (!resendResponse.ok) {
      const resendError = await resendResponse.text();
      console.error("[contact] Resend respondió con error:", resendResponse.status, resendError);
      sendJson(res, 502, {
        ok: false,
        error: "No pudimos enviar la consulta. Intenta de nuevo.",
      });
      return;
    }

    sendJson(res, 200, { ok: true });
  } catch (error) {
    console.error("[contact] Error enviando el correo:", error);
    sendJson(res, 502, {
      ok: false,
      error: "No pudimos enviar la consulta. Intenta de nuevo.",
    });
  }
}
