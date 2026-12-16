import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const HOST = '0.0.0.0';

const PHONE_REGEX = /^((03[23478]\d{7})|(\+[1-9]\d{7,14}))$/;
const CODE_REGEX = /^PRK-[A-Z0-9]+$/;

// Bounded deduplication cache so concurrent tabs/reloads never spam duplicate SMS
const dispatchedKeys = new Map<string, number>();

// Bounded per-IP sliding-window rate limiter for /api/sms/send-reminder
const smsRateBuckets = new Map<string, number[]>();
const SMS_RATE_WINDOW_MS = 60_000;
const SMS_RATE_MAX_REQUESTS = 20;

function checkSmsRateLimit(ip: string): boolean {
  const now = Date.now();
  const cutoff = now - SMS_RATE_WINDOW_MS;
  const existing = (smsRateBuckets.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (existing.length >= SMS_RATE_MAX_REQUESTS) {
    smsRateBuckets.set(ip, existing);
    return false;
  }
  existing.push(now);
  if (smsRateBuckets.size >= 2000 && !smsRateBuckets.has(ip)) {
    const oldestKey = smsRateBuckets.keys().next().value;
    if (oldestKey) smsRateBuckets.delete(oldestKey);
  }
  smsRateBuckets.set(ip, existing);
  return true;
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  // IPv4 private, loopback, link-local, and metadata ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  // IPv6 unique-local / link-local
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return true;
  }
  return false;
}

function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLocalHostname(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

function recordDispatchKey(key: string): boolean {
  const now = Date.now();
  if (dispatchedKeys.has(key)) {
    return false;
  }
  if (dispatchedKeys.size >= 500) {
    const oldestKey = dispatchedKeys.keys().next().value;
    if (oldestKey) dispatchedKeys.delete(oldestKey);
  }
  dispatchedKeys.set(key, now);
  return true;
}

function toE164Phone(phone: string): string {
  const clean = phone.trim().replace(/[\s\-().]/g, '');
  if (clean.startsWith('03') && clean.length === 10) {
    return `+261${clean.slice(1)}`;
  }
  return clean;
}

interface SmsReminderBody {
  reservationId?: unknown;
  confirmationCode?: unknown;
  phoneNumber?: unknown;
  garageName?: unknown;
  endTimeLabel?: unknown;
  spotLabel?: unknown;
  lang?: unknown;
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const httpServer = http.createServer(app);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=()');
    next();
  });

  app.use(express.json({ limit: '16kb' }));

  app.post('/api/sms/send-reminder', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkSmsRateLimit(clientIp)) {
      res.status(429).json({
        ok: false,
        error: 'Trop de requêtes SMS. Veuillez patienter une minute.',
      });
      return;
    }

    const body = (req.body || {}) as SmsReminderBody;
    const reservationId =
      typeof body.reservationId === 'string' ? body.reservationId.trim().slice(0, 128) : '';
    const confirmationCode =
      typeof body.confirmationCode === 'string' ? body.confirmationCode.trim().slice(0, 20) : '';
    const rawPhone =
      typeof body.phoneNumber === 'string' ? body.phoneNumber.trim().replace(/[\s\-().]/g, '') : '';
    const garageName =
      typeof body.garageName === 'string' ? body.garageName.trim().slice(0, 100) : '';
    const endTimeLabel =
      typeof body.endTimeLabel === 'string' ? body.endTimeLabel.trim().slice(0, 16) : '';
    const spotLabel =
      typeof body.spotLabel === 'string' ? body.spotLabel.trim().slice(0, 40) : '';
    const isFr = body.lang !== 'en';

    if (!reservationId || !CODE_REGEX.test(confirmationCode) || !PHONE_REGEX.test(rawPhone)) {
      res.status(400).json({ ok: false, error: 'Paramètres SMS invalides.' });
      return;
    }

    const formattedPhone = toE164Phone(rawPhone);
    const dedupeKey = `${reservationId}:${endTimeLabel}`;
    if (!recordDispatchKey(dedupeKey)) {
      res.json({
        ok: true,
        provider: 'deduplicated',
        formattedPhone,
      });
      return;
    }

    const smsText = isFr
      ? `ParkGrid (${confirmationCode}): Votre réservation à ${garageName || 'votre parking'}${spotLabel ? ` (${spotLabel})` : ''} expire dans 15 min à ${endTimeLabel}. Prolongez depuis l'app pour éviter les pénalités.`
      : `ParkGrid (${confirmationCode}): Your parking at ${garageName || 'your garage'}${spotLabel ? ` (${spotLabel})` : ''} expires in 15 min at ${endTimeLabel}. Extend in the app if needed.`;

    const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
    const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim();
    const twilioFrom = process.env.TWILIO_FROM_NUMBER?.trim();
    const webhookUrl = process.env.SMS_WEBHOOK_URL?.trim();
    const webhookToken = process.env.SMS_WEBHOOK_TOKEN?.trim();

    if (twilioSid && twilioToken && twilioFrom) {
      try {
        const authHeader = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
        const form = new URLSearchParams({
          To: formattedPhone,
          From: twilioFrom,
          Body: smsText,
        });
        const twResp = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${authHeader}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: form.toString(),
            signal: AbortSignal.timeout(6000),
          },
        );
        if (twResp.ok) {
          res.json({
            ok: true,
            provider: 'twilio',
            formattedPhone,
            smsBody: smsText,
          });
          return;
        }
      } catch (err) {
        console.error('Twilio SMS error:', err);
      }
    }

    if (webhookUrl && isSafeWebhookUrl(webhookUrl)) {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (webhookToken) {
          headers.Authorization = `Bearer ${webhookToken}`;
        }
        const hookResp = await fetch(webhookUrl, {
          method: 'POST',
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(6000),
          body: JSON.stringify({
            to: formattedPhone,
            message: smsText,
            confirmationCode,
            garageName,
            endTimeLabel,
            leadMinutes: 15,
          }),
        });
        if (hookResp.ok) {
          res.json({
            ok: true,
            provider: 'webhook',
            formattedPhone,
            smsBody: smsText,
          });
          return;
        }
      } catch (err) {
        console.error('SMS webhook error:', err);
      }
    } else if (webhookUrl) {
      console.warn('Blocked unsafe SMS_WEBHOOK_URL configuration.');
    }

    res.json({
      ok: true,
      provider: 'in_app_dispatch',
      formattedPhone,
      smsBody: smsText,
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, HOST, () => {
    console.log(`ParkGrid server listening on http://${HOST}:${PORT}`);
  });
}

void createServer();
