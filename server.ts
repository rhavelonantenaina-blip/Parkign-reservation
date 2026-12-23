import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReservationRecord, SpotSelection } from './backend/domain/types';
import { buildOfficialReceiptsPdf } from './backend/services/receiptPdfService';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const HOST = '0.0.0.0';

const PHONE_REGEX = /^((03[23478]\d{7})|(\+[1-9]\d{7,14}))$/;
const CODE_REGEX = /^PRK-[A-Z0-9]+$/;

interface FirebaseAppletConfig {
  projectId?: string;
  apiKey?: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
    }
  } catch (err) {
    console.warn('Unable to read firebase-applet-config.json:', err);
  }
  return {};
}

const FIREBASE_CONFIG = loadFirebaseConfig();
const BOOTSTRAPPED_SUPERADMIN_EMAILS = new Set([
  'rhavelonantenaina@gmail.com',
  'belhardo@gmail.com',
  'belhardor@gmail.com',
]);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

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

// Bounded per-caller sliding-window rate limiter for /api/backoffice/assistant
const aiRateBuckets = new Map<string, number[]>();
const AI_RATE_WINDOW_MS = 60_000;
const AI_RATE_MAX_REQUESTS = 24;

function checkAiRateLimit(bucketKey: string): boolean {
  const now = Date.now();
  const cutoff = now - AI_RATE_WINDOW_MS;
  const existing = (aiRateBuckets.get(bucketKey) ?? []).filter((ts) => ts > cutoff);
  if (existing.length >= AI_RATE_MAX_REQUESTS) {
    aiRateBuckets.set(bucketKey, existing);
    return false;
  }
  existing.push(now);
  if (aiRateBuckets.size >= 2000 && !aiRateBuckets.has(bucketKey)) {
    const oldestKey = aiRateBuckets.keys().next().value;
    if (oldestKey) aiRateBuckets.delete(oldestKey);
  }
  aiRateBuckets.set(bucketKey, existing);
  return true;
}

// Bounded per-caller sliding-window rate limiter for /api/receipts/send-email
const emailRateBuckets = new Map<string, number[]>();
const EMAIL_RATE_WINDOW_MS = 60_000;
const EMAIL_RATE_MAX_REQUESTS = 12;

function checkEmailRateLimit(bucketKey: string): boolean {
  const now = Date.now();
  const cutoff = now - EMAIL_RATE_WINDOW_MS;
  const existing = (emailRateBuckets.get(bucketKey) ?? []).filter((ts) => ts > cutoff);
  if (existing.length >= EMAIL_RATE_MAX_REQUESTS) {
    emailRateBuckets.set(bucketKey, existing);
    return false;
  }
  existing.push(now);
  if (emailRateBuckets.size >= 2000 && !emailRateBuckets.has(bucketKey)) {
    const oldestKey = emailRateBuckets.keys().next().value;
    if (oldestKey) emailRateBuckets.delete(oldestKey);
  }
  emailRateBuckets.set(bucketKey, existing);
  return true;
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function verifyAuthenticatedFirebaseUser(
  idToken: string,
): Promise<{ ok: true; uid: string; email: string } | { ok: false; status: number; error: string }> {
  const apiKey = FIREBASE_CONFIG.apiKey?.trim();
  if (!apiKey) {
    return { ok: false, status: 500, error: 'Configuration Firebase serveur incomplète.' };
  }

  let lookupData: {
    users?: Array<{
      localId?: string;
      email?: string;
      providerUserInfo?: Array<{ providerId?: string }>;
    }>;
  };
  try {
    const lookupResp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!lookupResp.ok) {
      return { ok: false, status: 401, error: 'Session expirée ou invalide.' };
    }
    lookupData = (await lookupResp.json()) as typeof lookupData;
  } catch {
    return { ok: false, status: 502, error: 'Impossible de vérifier votre session.' };
  }

  const fbUser = lookupData.users?.[0];
  const uid = fbUser?.localId?.trim() || '';
  const email = fbUser?.email?.trim().toLowerCase() || '';
  const hasNonAnonProvider = Boolean(fbUser?.providerUserInfo && fbUser.providerUserInfo.length > 0);
  if (!uid || !email || !hasNonAnonProvider) {
    return { ok: false, status: 401, error: 'Compte client authentifié requis.' };
  }
  return { ok: true, uid, email };
}

function buildStaffEmailKey(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 128);
}

interface VerifiedStaffCaller {
  uid: string;
  email: string;
  role: string;
}

async function verifyBackofficeCaller(
  idToken: string,
): Promise<{ ok: true; caller: VerifiedStaffCaller } | { ok: false; status: number; error: string }> {
  const apiKey = FIREBASE_CONFIG.apiKey?.trim();
  const projectId = FIREBASE_CONFIG.projectId?.trim();
  const databaseId = FIREBASE_CONFIG.firestoreDatabaseId?.trim() || '(default)';
  if (!apiKey || !projectId) {
    return { ok: false, status: 500, error: 'Configuration Firebase serveur incomplète.' };
  }

  let lookupData: {
    users?: Array<{
      localId?: string;
      email?: string;
      emailVerified?: boolean;
      providerUserInfo?: Array<{ providerId?: string }>;
    }>;
  };
  try {
    const lookupResp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!lookupResp.ok) {
      return { ok: false, status: 401, error: 'Jeton d’authentification invalide ou expiré.' };
    }
    lookupData = (await lookupResp.json()) as typeof lookupData;
  } catch {
    return { ok: false, status: 502, error: 'Impossible de vérifier votre session Firebase.' };
  }

  const fbUser = lookupData.users?.[0];
  const uid = fbUser?.localId?.trim() || '';
  const email = fbUser?.email?.trim().toLowerCase() || '';
  const emailVerified = Boolean(fbUser?.emailVerified);
  const hasNonAnonProvider = Boolean(fbUser?.providerUserInfo && fbUser.providerUserInfo.length > 0);
  if (!uid || !email || !hasNonAnonProvider) {
    return { ok: false, status: 401, error: 'Compte Backoffice authentifié requis.' };
  }

  const emailKey = buildStaffEmailKey(email);
  try {
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/staffAccounts/${encodeURIComponent(emailKey)}`;
    const fsResp = await fetch(docUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(5000),
    });

    if (fsResp.ok) {
      const fsDoc = (await fsResp.json()) as {
        fields?: {
          status?: { stringValue?: string };
          role?: { stringValue?: string };
          authUid?: { stringValue?: string };
        };
      };
      const status = fsDoc.fields?.status?.stringValue || '';
      const role = fsDoc.fields?.role?.stringValue || '';
      const boundUid = fsDoc.fields?.authUid?.stringValue || '';
      const uidMatches = boundUid ? boundUid === uid : emailVerified;
      if (
        status === 'active' &&
        uidMatches &&
        ['superadmin', 'admin', 'agent_parking'].includes(role)
      ) {
        return { ok: true, caller: { uid, email, role } };
      }
      return { ok: false, status: 403, error: 'Accès refusé : compte Backoffice inactif ou non autorisé.' };
    }

    if (fsResp.status === 404 && emailVerified && BOOTSTRAPPED_SUPERADMIN_EMAILS.has(email)) {
      return { ok: true, caller: { uid, email, role: 'superadmin' } };
    }
  } catch {
    return { ok: false, status: 502, error: 'Erreur lors du contrôle des habilitations Backoffice.' };
  }

  return { ok: false, status: 403, error: 'Accès réservé au personnel Backoffice actif.' };
}

interface BackofficeAssistantBody {
  message?: unknown;
  topic?: unknown;
  lang?: unknown;
  history?: unknown;
  context?: unknown;
}

function sanitizeNumber(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? Math.max(0, Math.round(num)) : fallback;
}

function buildBackofficeSystemInstruction(params: {
  isFr: boolean;
  topic: string;
  callerRole: string;
  context: {
    totalGarages: number;
    activeGarages: number;
    maintenanceGarages: number;
    avgHourlyRateMga: number;
    staffCount: number;
    coveredGaragesCount: number;
    activeReservations: number;
    completedReservations: number;
    cancelledReservations: number;
    totalRevenueMga: number;
    auditEventsCount: number;
  };
}): string {
  const { isFr, topic, callerRole, context } = params;
  const topicFocusMap: Record<string, string> = {
    security: isFr
      ? 'Priorité demandée : Sécurité applicative (RBAC Firestore, protection UID, verrouillage d’inactivité, audit immuable, anti-SSRF, sécurité des paiements et comptes agents).'
      : 'Requested focus: Application security (Firestore RBAC, UID binding, idle lock, audit logs, payment & agent account hardening).',
    marketing: isFr
      ? 'Priorité demandée : Marketing & Acquisition (Antananarivo, partenariats entreprises/hôtels/aéroport Ivato, campagnes MVola/Orange Money/Airtel Money, tarification horaire en Ariary MGA).'
      : 'Requested focus: Marketing & Growth (Antananarivo acquisition, B2B/hotel/Ivato partnerships, mobile money promotions, MGA pricing).',
    clientele: isFr
      ? 'Priorité demandée : Expérience Clientèle & Rétention (réduction des annulations avant T-1h, rappels SMS T-15 min, fluidité Pass QR, itinéraire GPS en direct, support client).'
      : 'Requested focus: Customer Experience & Retention (reducing cancellations, T-15m SMS alerts, QR Pass onboarding, live GPS navigation).',
    operations: isFr
      ? 'Priorité demandée : Opérations & Couverture terrain (affectation des agents parking par site, gestion maintenance vs actif, rotation des 30 places par site, heures de pointe).'
      : 'Requested focus: Field Operations (agent staffing per site, active vs maintenance control, 30-bay turnover, peak-hour management).',
    all: isFr
      ? 'Priorité demandée : Conseil stratégique global (sécurité, marketing, clientèle, tarification MGA et exploitation).'
      : 'Requested focus: Comprehensive advisory across security, marketing, customer retention, pricing, and operations.',
  };

  if (isFr) {
    return [
      'Tu es l’assistant IA stratégique du Backoffice ParkGrid, une plateforme de réservation de parking multi-places à Antananarivo (Madagascar).',
      'Architecture réelle de ParkGrid : 30 places numérotées par parking avec créneaux de 30 min, réservation simultanée jusqu’à 3 places, tarifs en Ariary (MGA) + 8 % de frais de service, paiements MVola / Orange Money / Airtel Money / carte bancaire, Pass QR, suivi d’itinéraire en direct (Google Maps / Leaflet), rappels SMS T-15 min, annulation autorisée jusqu’à T-1h, Backoffice RBAC (superadmin, admin, agent_parking) avec journal d’audit immuable et verrouillage d’inactivité 15 min.',
      `Rôle de l’opérateur qui te consulte : ${callerRole}.`,
      topicFocusMap[topic] || topicFocusMap.all,
      `Indicateurs agrégés actuels (sans données personnelles) : ${context.activeGarages}/${context.totalGarages} parkings publiés (${context.maintenanceGarages} en maintenance), ${context.coveredGaragesCount} sites dotés d’agents, ${context.staffCount} comptes staff, tarif horaire moyen ${context.avgHourlyRateMga} Ar/h, ${context.activeReservations} réservations actives, ${context.completedReservations} clôturées, ${context.cancelledReservations} annulées, volume cumulé ${context.totalRevenueMga} Ar, ${context.auditEventsCount} événements d’audit.`,
      'Règles de réponse : réponds en français clair, structuré, concret et actionnable (listes courtes à puces, sans jargon inutile ni syntaxe markdown lourde). Donne des recommandations adaptées au contexte malgache et aux métriques ci-dessus. N’invente jamais de fausses données personnelles et ne demande jamais de mots de passe ou clés API.',
    ].join('\n');
  }

  return [
    'You are the strategic Backoffice AI Advisor for ParkGrid, a multi-spot parking reservation platform in Antananarivo, Madagascar.',
    'ParkGrid platform facts: 30 numbered bays per garage in 30-minute slots, up to 3 simultaneous spots per booking, MGA pricing + 8% service fee, MVola / Orange Money / Airtel Money / card checkout, QR Pass, live route tracking, T-15m SMS alerts, T-1h cancellation rule, RBAC Backoffice (superadmin, admin, agent_parking) with immutable audit log and 15-min idle lock.',
    `Operator role: ${callerRole}.`,
    topicFocusMap[topic] || topicFocusMap.all,
    `Current anonymized metrics: ${context.activeGarages}/${context.totalGarages} active garages (${context.maintenanceGarages} maintenance), ${context.coveredGaragesCount} staffed sites, ${context.staffCount} staff accounts, avg rate ${context.avgHourlyRateMga} MGA/h, ${context.activeReservations} active bookings, ${context.completedReservations} completed, ${context.cancelledReservations} cancelled, total volume ${context.totalRevenueMga} MGA, ${context.auditEventsCount} audit events.`,
    'Guidelines: respond concisely in clear English with practical, actionable bullet points tailored to Antananarivo operations. Never invent PII or ask for secrets.',
  ].join('\n');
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

  app.use(express.json({ limit: '64kb' }));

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

  app.post('/api/backoffice/assistant', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!tokenMatch || !tokenMatch[1]?.trim()) {
      res.status(401).json({
        ok: false,
        error: 'Authentification Backoffice requise.',
      });
      return;
    }

    const verification = await verifyBackofficeCaller(tokenMatch[1].trim());
    if (verification.ok === false) {
      res.status(verification.status).json({
        ok: false,
        error: verification.error,
      });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rateKey = `${verification.caller.uid}:${clientIp}`;
    if (!checkAiRateLimit(rateKey)) {
      res.status(429).json({
        ok: false,
        error: 'Trop de requêtes vers l’assistant Gemini. Réessayez dans une minute.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        error:
          'Clé GEMINI_API_KEY non configurée sur le serveur. Vérifiez votre clé dans Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as BackofficeAssistantBody;
    const isFr = body.lang !== 'en';
    const message =
      typeof body.message === 'string' ? body.message.trim().slice(0, 1500) : '';
    if (!message) {
      res.status(400).json({
        ok: false,
        error: isFr ? 'Veuillez saisir une question.' : 'Please enter a question.',
      });
      return;
    }

    const allowedTopics = new Set([
      'all',
      'security',
      'marketing',
      'clientele',
      'operations',
    ]);
    const topic =
      typeof body.topic === 'string' && allowedTopics.has(body.topic)
        ? body.topic
        : 'all';

    const rawHistory = Array.isArray(body.history) ? body.history.slice(-8) : [];
    const safeHistory = rawHistory
      .filter(
        (item): item is { role: 'user' | 'assistant'; text: string } =>
          Boolean(item) &&
          typeof item === 'object' &&
          ((item as { role?: unknown }).role === 'user' ||
            (item as { role?: unknown }).role === 'assistant') &&
          typeof (item as { text?: unknown }).text === 'string' &&
          (item as { text: string }).text.trim().length > 0,
      )
      .map((item) => ({
        role: item.role,
        text: item.text.trim().slice(0, 1000),
      }));

    const rawCtx =
      body.context && typeof body.context === 'object'
        ? (body.context as Record<string, unknown>)
        : {};
    const safeContext = {
      totalGarages: sanitizeNumber(rawCtx.totalGarages, 0),
      activeGarages: sanitizeNumber(rawCtx.activeGarages, 0),
      maintenanceGarages: sanitizeNumber(rawCtx.maintenanceGarages, 0),
      avgHourlyRateMga: sanitizeNumber(rawCtx.avgHourlyRateMga, 0),
      staffCount: sanitizeNumber(rawCtx.staffCount, 0),
      coveredGaragesCount: sanitizeNumber(rawCtx.coveredGaragesCount, 0),
      activeReservations: sanitizeNumber(rawCtx.activeReservations, 0),
      completedReservations: sanitizeNumber(rawCtx.completedReservations, 0),
      cancelledReservations: sanitizeNumber(rawCtx.cancelledReservations, 0),
      totalRevenueMga: sanitizeNumber(rawCtx.totalRevenueMga, 0),
      auditEventsCount: sanitizeNumber(rawCtx.auditEventsCount, 0),
    };

    const systemInstruction = buildBackofficeSystemInstruction({
      isFr,
      topic,
      callerRole: verification.caller.role,
      context: safeContext,
    });

    const formattedInput =
      safeHistory.length > 0
        ? [
            isFr ? 'Historique récent de la discussion :' : 'Recent conversation history:',
            ...safeHistory.map(
              (turn) =>
                `${turn.role === 'user' ? (isFr ? 'Opérateur' : 'Operator') : 'Gemini'}: ${turn.text}`,
            ),
            '',
            `${isFr ? 'Nouvelle question de l’opérateur' : 'New operator question'}: ${message}`,
          ].join('\n')
        : message;

    const model = 'gemini-4-hydrogen';

    try {
      const interaction = await ai.interactions.create({
        model,
        input: formattedInput,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const reply = interaction.output_text?.trim();
      if (!reply) {
        res.status(502).json({
          ok: false,
          error: isFr
            ? 'Gemini n’a renvoyé aucune réponse exploitable. Réessayez.'
            : 'Gemini returned an empty response. Please try again.',
        });
        return;
      }

      res.json({
        ok: true,
        reply,
        model,
      });
    } catch (err) {
      console.error('Backoffice Gemini error:', err);
      const errMsg = err instanceof Error ? err.message : String(err);
      const lowerMsg = errMsg.toLowerCase();
      if (
        lowerMsg.includes('api_key_invalid') ||
        lowerMsg.includes('permission_denied') ||
        lowerMsg.includes('403')
      ) {
        res.status(403).json({
          ok: false,
          error: isFr
            ? 'Clé Gemini refusée ou manquante. Vérifiez votre clé dans Settings > Secrets.'
            : 'Gemini API key rejected or missing. Check your key in Settings > Secrets.',
        });
        return;
      }
      if (lowerMsg.includes('resource_exhausted') || lowerMsg.includes('429')) {
        res.status(429).json({
          ok: false,
          error: isFr
            ? 'Quota Gemini temporairement atteint. Patientez quelques instants ou vérifiez votre quota dans Settings > Secrets.'
            : 'Gemini quota temporarily reached. Please wait or check Settings > Secrets.',
        });
        return;
      }
      res.status(502).json({
        ok: false,
        error: isFr
          ? 'Erreur de communication avec Gemini. Veuillez réessayer.'
          : 'Error communicating with Gemini. Please try again.',
      });
    }
  });

  app.post('/api/receipts/send-email', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!tokenMatch || !tokenMatch[1]?.trim()) {
      res.status(401).json({
        ok: false,
        error: 'Connexion requise pour envoyer le récapitulatif PDF par e-mail.',
      });
      return;
    }

    const userVerification = await verifyAuthenticatedFirebaseUser(tokenMatch[1].trim());
    if (userVerification.ok === false) {
      res.status(userVerification.status).json({
        ok: false,
        error: userVerification.error,
      });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkEmailRateLimit(`${userVerification.uid}:${clientIp}`)) {
      res.status(429).json({
        ok: false,
        error: 'Trop d’envois d’e-mails en peu de temps. Veuillez patienter une minute.',
      });
      return;
    }

    const body = (req.body || {}) as {
      recipientEmail?: unknown;
      customerName?: unknown;
      lang?: unknown;
      reservations?: unknown;
    };

    const isFr = body.lang !== 'en';
    const recipientEmail =
      typeof body.recipientEmail === 'string'
        ? body.recipientEmail.trim().toLowerCase().slice(0, 120)
        : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(recipientEmail)) {
      res.status(400).json({
        ok: false,
        error: isFr ? 'Adresse e-mail de destination invalide.' : 'Invalid recipient email address.',
      });
      return;
    }

    const customerName =
      typeof body.customerName === 'string' && body.customerName.trim().length > 0
        ? body.customerName.trim().slice(0, 80)
        : userVerification.email;

    if (!Array.isArray(body.reservations) || body.reservations.length === 0) {
      res.status(400).json({
        ok: false,
        error: isFr ? 'Aucune réservation à inclure dans le PDF.' : 'No reservations to include.',
      });
      return;
    }

    const sanitizedReservations: ReservationRecord[] = [];
    for (const rawItem of body.reservations.slice(0, 50)) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const r = rawItem as Record<string, unknown>;
      const confirmationCode =
        typeof r.confirmationCode === 'string' ? r.confirmationCode.trim().slice(0, 20) : '';
      const reservationDate =
        typeof r.reservationDate === 'string' ? r.reservationDate.trim().slice(0, 10) : '';
      if (!CODE_REGEX.test(confirmationCode) || !/^\d{4}-\d{2}-\d{2}$/.test(reservationDate)) {
        continue;
      }

      const rawSpots = Array.isArray(r.spots) ? r.spots.slice(0, 3) : [];
      const spots: SpotSelection[] = rawSpots
        .map((s) => {
          if (!s || typeof s !== 'object') return null;
          const sp = s as Record<string, unknown>;
          const spotNumber = Math.trunc(Number(sp.spotNumber));
          const startSlot = Math.trunc(Number(sp.startSlot));
          const endSlot = Math.trunc(Number(sp.endSlot));
          if (
            !Number.isFinite(spotNumber) ||
            spotNumber < 1 ||
            spotNumber > 30 ||
            !Number.isFinite(startSlot) ||
            startSlot < 0 ||
            startSlot > 46 ||
            !Number.isFinite(endSlot) ||
            endSlot <= startSlot ||
            endSlot > 47
          ) {
            return null;
          }
          return { spotNumber, startSlot, endSlot };
        })
        .filter((x): x is SpotSelection => x !== null);

      if (spots.length === 0) continue;

      const status =
        r.status === 'cancelled' || r.status === 'completed' ? r.status : 'active';
      const totalHours = Math.max(0.5, Math.min(72, Number(r.totalHours) || 1));
      const totalAmount = Math.max(0, Math.min(2_000_000, Math.round(Number(r.totalAmount) || 0)));
      const ps =
        r.paymentSummary && typeof r.paymentSummary === 'object'
          ? (r.paymentSummary as Record<string, unknown>)
          : {};

      sanitizedReservations.push({
        id: typeof r.id === 'string' ? r.id.slice(0, 128) : confirmationCode,
        userId: userVerification.uid,
        confirmationCode,
        garageId: typeof r.garageId === 'string' ? r.garageId.slice(0, 64) : 'parkgrid',
        garageName:
          typeof r.garageName === 'string' && r.garageName.trim()
            ? r.garageName.trim().slice(0, 100)
            : 'Parking ParkGrid',
        reservationDate,
        spots,
        totalHours,
        totalAmount,
        status,
        paymentSummary: {
          cardholderName:
            typeof ps.cardholderName === 'string' && ps.cardholderName.trim()
              ? ps.cardholderName.trim().slice(0, 80)
              : customerName,
          last4:
            typeof ps.last4 === 'string' && /^\d{4}$/.test(ps.last4) ? ps.last4 : '0000',
          expiry:
            typeof ps.expiry === 'string' && /^\d{4}$/.test(ps.expiry) ? ps.expiry : '1230',
          receiptEmail:
            typeof ps.receiptEmail === 'string' && ps.receiptEmail.trim()
              ? ps.receiptEmail.trim().slice(0, 120)
              : recipientEmail,
        },
      });
    }

    if (sanitizedReservations.length === 0) {
      res.status(400).json({
        ok: false,
        error: isFr
          ? 'Données de réservation invalides pour le récapitulatif PDF.'
          : 'Invalid reservation entries for PDF summary.',
      });
      return;
    }

    const sentAtIso = new Date().toISOString();
    const pdfPayload = buildOfficialReceiptsPdf({
      lang: isFr ? 'fr' : 'en',
      customerName,
      customerEmail: recipientEmail,
      reservations: sanitizedReservations,
      generatedAtIso: sentAtIso,
    });
    const pdfBase64 = Buffer.from(pdfPayload.arrayBuffer).toString('base64');

    const subject = isFr
      ? `ParkGrid — Récapitulatif officiel PDF (${pdfPayload.documentRef})`
      : `ParkGrid — Official PDF E-Receipts Summary (${pdfPayload.documentRef})`;

    const textBody = isFr
      ? `Bonjour ${customerName},\n\nVeuillez trouver ci-joint votre récapitulatif officiel PDF ParkGrid (${pdfPayload.documentRef}) regroupant ${sanitizedReservations.length} réservation(s).\n\nMerci d'utiliser ParkGrid à Antananarivo.`
      : `Hello ${customerName},\n\nPlease find attached your official ParkGrid PDF e-receipts summary (${pdfPayload.documentRef}) covering ${sanitizedReservations.length} reservation(s).\n\nThank you for parking with ParkGrid.`;

    const htmlBody = `
      <div style="font-family:sans-serif;color:#18181b;max-width:560px;line-height:1.5">
        <h2 style="margin:0 0 8px 0">ParkGrid — ${escapeHtml(isFr ? 'Récapitulatif officiel PDF' : 'Official PDF Summary')}</h2>
        <p style="margin:0 0 12px 0;color:#52525b">${escapeHtml(isFr ? 'Référence document' : 'Document reference')} : <strong>${escapeHtml(pdfPayload.documentRef)}</strong></p>
        <p style="margin:0 0 12px 0">${escapeHtml(isFr ? `Bonjour ${customerName}, vous trouverez en pièce jointe votre document PDF officiel regroupant ${sanitizedReservations.length} e-reçu(s) de stationnement.` : `Hello ${customerName}, attached is your official PDF summary covering ${sanitizedReservations.length} parking e-receipt(s).`)}</p>
        <p style="font-size:12px;color:#71717a">ParkGrid · Antananarivo, Madagascar</p>
      </div>
    `.trim();

    const resendApiKey = process.env.RESEND_API_KEY?.trim();
    const emailFrom =
      process.env.EMAIL_FROM?.trim() || 'ParkGrid E-Reçus <onboarding@resend.dev>';
    const emailWebhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
    const emailWebhookToken = process.env.EMAIL_WEBHOOK_TOKEN?.trim();

    if (resendApiKey) {
      try {
        const resendResp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(8000),
          body: JSON.stringify({
            from: emailFrom,
            to: [recipientEmail],
            subject,
            text: textBody,
            html: htmlBody,
            attachments: [
              {
                filename: pdfPayload.filename,
                content: pdfBase64,
              },
            ],
          }),
        });
        if (resendResp.ok) {
          res.json({
            ok: true,
            provider: 'resend',
            recipientEmail,
            filename: pdfPayload.filename,
            documentRef: pdfPayload.documentRef,
            sentAtIso,
          });
          return;
        }
      } catch (err) {
        console.error('Resend receipt email error:', err);
      }
    }

    if (emailWebhookUrl && isSafeWebhookUrl(emailWebhookUrl)) {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (emailWebhookToken) {
          headers.Authorization = `Bearer ${emailWebhookToken}`;
        }
        const hookResp = await fetch(emailWebhookUrl, {
          method: 'POST',
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
          body: JSON.stringify({
            to: recipientEmail,
            subject,
            text: textBody,
            html: htmlBody,
            documentRef: pdfPayload.documentRef,
            attachment: {
              filename: pdfPayload.filename,
              contentType: 'application/pdf',
              base64: pdfBase64,
            },
          }),
        });
        if (hookResp.ok) {
          res.json({
            ok: true,
            provider: 'webhook',
            recipientEmail,
            filename: pdfPayload.filename,
            documentRef: pdfPayload.documentRef,
            sentAtIso,
          });
          return;
        }
      } catch (err) {
        console.error('Email webhook error:', err);
      }
    } else if (emailWebhookUrl) {
      console.warn('Blocked unsafe EMAIL_WEBHOOK_URL configuration.');
    }

    res.json({
      ok: true,
      provider: 'in_app_dispatch',
      recipientEmail,
      filename: pdfPayload.filename,
      documentRef: pdfPayload.documentRef,
      sentAtIso,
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
