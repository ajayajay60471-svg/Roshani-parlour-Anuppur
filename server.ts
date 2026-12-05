import 'dotenv/config';
import { GoogleGenAI, Type } from '@google/genai';
import crypto from 'crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import {
  addDaysIso,
  buildDay0WhatsappText,
  buildInitialVisits,
  buildReminderWhatsappText,
  CLINIC_CONFIG,
  getTodayIso,
} from './src/data/dentalData.ts';
import type {
  AutomationConfig,
  PatientVisit,
  PrescriptionItem,
} from './src/data/dentalData.ts';

type DeskRole = 'compounder' | 'doctor' | 'site';

interface ClinicDatabase {
  visits: PatientVisit[];
  settings: AutomationConfig;
  passcodeHash?: string;
}

interface PresenceSummary {
  compounderCount: number;
  doctorCount: number;
  totalClients: number;
}

interface TrackedSocket extends WebSocket {
  deskRole?: DeskRole;
  isAuthenticated?: boolean;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'clinic-db.json');
const PORT = Number(process.env.PORT) || 3000;

const SESSION_SECRET =
  process.env.CLINIC_SESSION_SECRET && process.env.CLINIC_SESSION_SECRET.trim()
    ? process.env.CLINIC_SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const DEFAULT_SETTINGS: AutomationConfig = {
  mode: 'whatsapp_direct',
  webhookUrl: '',
  clinicDoctorName: CLINIC_CONFIG.doctorDefault,
  doctorDegree: CLINIC_CONFIG.degreeDefault,
};

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const publicBookAttempts = new Map<string, { count: number; resetAt: number }>();
const voiceParseAttempts = new Map<string, { count: number; resetAt: number }>();
const voiceParseAttempts = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(
  bucket: Map<string, { count: number; resetAt: number }>,
  key: string,
  maxAttempts: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const entry = bucket.get(key);
  if (!entry || now > entry.resetAt) {
    bucket.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxAttempts) {
    return false;
  }
  entry.count += 1;
  return true;
}

function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyStoredHash(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(passcode, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function verifyEnvPasscode(candidate: string, envValue: string): boolean {
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(envValue).digest();
  return crypto.timingSafeEqual(a, b);
}

function signStaffToken(): string {
  const exp = Date.now() + SESSION_TTL_MS;
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = Buffer.from(JSON.stringify({ exp, nonce })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyStaffToken(token: string | undefined | null): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return false;

  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf-8')
    ) as { exp?: number };
    return typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80:')
    ) {
      return true;
    }
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      return isPrivateOrReservedIp(mapped);
    }
  }
  return false;
}

function isSafeExternalWebhookUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    if (net.isIP(host) && isPrivateOrReservedIp(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function ensureDatabase(): ClinicDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<ClinicDatabase>;
      if (Array.isArray(parsed.visits) && parsed.visits.length > 0) {
        return {
          visits: parsed.visits,
          settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
          passcodeHash:
            typeof parsed.passcodeHash === 'string'
              ? parsed.passcodeHash
              : undefined,
        };
      }
    } catch {
      // Fall back to fresh seed below if file was corrupted
    }
  }

  const seeded: ClinicDatabase = {
    visits: buildInitialVisits(),
    settings: DEFAULT_SETTINGS,
  };
  saveDatabase(seeded);
  return seeded;
}

function saveDatabase(db: ClinicDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DB_PATH);
}

function computeNextToken(visits: PatientVisit[]): string {
  const maxNum = visits.reduce((max, v) => {
    const parsed = parseInt(String(v.tokenNo || '').replace(/\D/g, ''), 10);
    return Number.isFinite(parsed) && parsed > max ? parsed : max;
  }, 106);
  return `RX-${maxNum + 1}`;
}

function sanitizePrescriptions(input: unknown): PrescriptionItem[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((item, idx): PrescriptionItem | null => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const medicine = String(obj.medicine || '').trim().slice(0, 120);
      if (!medicine) return null;
      return {
        id: String(obj.id || `med-${Date.now()}-${idx}`).slice(0, 64),
        medicine,
        dosage: String(obj.dosage || '1-0-1').trim().slice(0, 40),
        days: String(obj.days || '5 Days').trim().slice(0, 40),
        instruction: String(obj.instruction || 'After Meal').trim().slice(0, 80),
      };
    })
    .filter((m): m is PrescriptionItem => m !== null);
}

async function startServer() {
  let db = ensureDatabase();

  const app = express();
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '8mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  function getEnvPasscode(): string {
    return (process.env.CLINIC_PASSCODE || '').trim();
  }

  function isSetupRequired(): boolean {
    return !getEnvPasscode() && !db.passcodeHash;
  }

  function requireStaffAuth(
    req: Request,
    res: Response,
    next: NextFunction
  ): void {
    const token = extractBearerToken(req);
    if (!verifyStaffToken(token)) {
      res.status(401).json({ error: 'Clinic staff authentication required.' });
      return;
    }
    next();
  }

  function getPresence(): PresenceSummary {
    let compounderCount = 0;
    let doctorCount = 0;
    let totalClients = 0;
    wss.clients.forEach((client) => {
      const sock = client as TrackedSocket;
      if (sock.readyState === WebSocket.OPEN && sock.isAuthenticated) {
        totalClients += 1;
        if (sock.deskRole === 'compounder') compounderCount += 1;
        if (sock.deskRole === 'doctor') doctorCount += 1;
      }
    });
    return { compounderCount, doctorCount, totalClients };
  }

  function broadcast(payload: Record<string, unknown>): void {
    const message = JSON.stringify(payload);
    wss.clients.forEach((client) => {
      const sock = client as TrackedSocket;
      if (sock.readyState === WebSocket.OPEN && sock.isAuthenticated) {
        sock.send(message);
      }
    });
  }

  wss.on('connection', (ws: TrackedSocket, req) => {
    let role: DeskRole = 'doctor';
    let token: string | null = null;
    try {
      const url = new URL(req.url || '/ws', 'http://localhost');
      const roleParam = url.searchParams.get('role');
      if (
        roleParam === 'compounder' ||
        roleParam === 'doctor' ||
        roleParam === 'site'
      ) {
        role = roleParam;
      }
      token = url.searchParams.get('token');
    } catch {
      role = 'doctor';
    }

    if (!verifyStaffToken(token)) {
      ws.close(4401, 'Authentication required');
      return;
    }

    ws.isAuthenticated = true;
    ws.deskRole = role;

    ws.send(
      JSON.stringify({
        type: 'state:sync',
        visits: db.visits,
        settings: db.settings,
        presence: getPresence(),
      })
    );
    broadcast({ type: 'presence:updated', presence: getPresence() });

    ws.on('message', (raw) => {
      if (!ws.isAuthenticated) return;
      try {
        const msg = JSON.parse(String(raw)) as {
          type?: string;
          role?: DeskRole;
        };
        if (
          msg.type === 'role:announce' &&
          (msg.role === 'compounder' ||
            msg.role === 'doctor' ||
            msg.role === 'site')
        ) {
          ws.deskRole = msg.role;
          broadcast({ type: 'presence:updated', presence: getPresence() });
        }
      } catch {
        // Ignore malformed messages
      }
    });

    ws.on('close', () => {
      broadcast({ type: 'presence:updated', presence: getPresence() });
    });
  });

  // Auth Status
  app.get('/api/auth/status', (req, res) => {
    const token = extractBearerToken(req);
    res.json({
      requiresSetup: isSetupRequired(),
      authenticated: verifyStaffToken(token),
    });
  });

  // First-Run Clinic Passcode Claim (One-Time Only)
  app.post('/api/auth/setup', (req, res) => {
    if (!isSetupRequired()) {
      res
        .status(403)
        .json({ error: 'Clinic passcode is already configured.' });
      return;
    }

    const passcode = String((req.body || {}).passcode || '').trim();
    if (passcode.length < 4 || passcode.length > 64) {
      res
        .status(400)
        .json({ error: 'Passcode must be between 4 and 64 characters.' });
      return;
    }

    db.passcodeHash = hashPasscode(passcode);
    saveDatabase(db);

    const token = signStaffToken();
    res.status(201).json({ token, requiresSetup: false });
  });

  // Staff Login
  app.post('/api/auth/login', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(loginAttempts, ip, 10, 15 * 60 * 1000)) {
      res
        .status(429)
        .json({ error: 'Too many attempts. Please wait 15 minutes.' });
      return;
    }

    if (isSetupRequired()) {
      res.status(400).json({ error: 'First-time passcode setup required.' });
      return;
    }

    const passcode = String((req.body || {}).passcode || '').trim();
    if (!passcode) {
      res.status(400).json({ error: 'Passcode is required.' });
      return;
    }

    const envPass = getEnvPasscode();
    const valid = envPass
      ? verifyEnvPasscode(passcode, envPass)
      : db.passcodeHash
        ? verifyStoredHash(passcode, db.passcodeHash)
        : false;

    if (!valid) {
      res.status(401).json({ error: 'Incorrect clinic passcode.' });
      return;
    }

    loginAttempts.delete(ip);
    const token = signStaffToken();
    res.json({ token });
  });

  // Public Patient Website Appointment Booking (No patient list leaked, strictly writes waiting entry)
  app.post('/api/public/book', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(publicBookAttempts, ip, 8, 10 * 60 * 1000)) {
      res
        .status(429)
        .json({ error: 'Too many requests. Please try again shortly.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const patientName = String(body.patientName || '').trim().slice(0, 80);
    const phone = String(body.phone || '').replace(/\D/g, '').slice(-10);

    if (patientName.length < 2 || phone.length !== 10) {
      res
        .status(400)
        .json({ error: 'Valid patient name and 10-digit phone required.' });
      return;
    }

    const today = getTodayIso();
    const visit: PatientVisit = {
      id: `visit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tokenNo: computeNextToken(db.visits),
      patientName,
      phone,
      ageGender: 'Online',
      toothRef: '',
      diagnosis:
        String(body.diagnosis || '').trim().slice(0, 140) ||
        'Online Appointment Request',
      visitDate: String(body.visitDate || today).trim().slice(0, 20) || today,
      followUpDate: '',
      followUpReason: '',
      prescriptions: [],
      notes: String(body.notes || '').trim().slice(0, 240),
      day0Sent: false,
      reminderSent: false,
      status: 'waiting',
      createdAt: new Date().toISOString(),
    };

    db.visits = [visit, ...db.visits];
    saveDatabase(db);
    broadcast({ type: 'visit:created', visit });

    res.status(201).json({ ok: true, tokenNo: visit.tokenNo });
  });

  // PROTECTED REST API: Fetch authoritative clinic state
  app.get('/api/clinic/state', requireStaffAuth, (_req, res) => {
    res.json({
      visits: db.visits,
      settings: db.settings,
      presence: getPresence(),
    });
  });

  // PROTECTED REST API: Create visit / check-in
  app.post('/api/visits', requireStaffAuth, (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const patientName = String(body.patientName || '').trim().slice(0, 80);
    const phone = String(body.phone || '').replace(/\D/g, '').slice(-10);

    if (patientName.length < 2) {
      res.status(400).json({ error: 'Patient name is required.' });
      return;
    }
    if (phone.length !== 10) {
      res
        .status(400)
        .json({ error: 'Valid 10-digit WhatsApp number is required.' });
      return;
    }

    const incomingId = String(body.id || '').trim().slice(0, 64);
    if (incomingId) {
      const existing = db.visits.find((v) => v.id === incomingId);
      if (existing) {
        res.json({ visit: existing });
        return;
      }
    }

    const today = getTodayIso();
    const rawStatus = String(body.status || 'waiting');
    const status: PatientVisit['status'] =
      rawStatus === 'active' || rawStatus === 'completed' ? rawStatus : 'waiting';

    const visit: PatientVisit = {
      id:
        incomingId ||
        `visit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tokenNo:
        String(body.tokenNo || '').trim().slice(0, 20) ||
        computeNextToken(db.visits),
      patientName,
      phone,
      ageGender: String(body.ageGender || 'Adult').trim().slice(0, 30) || 'Adult',
      toothRef: String(body.toothRef || '').trim().slice(0, 80),
      diagnosis:
        String(body.diagnosis || '').trim().slice(0, 140) ||
        'Dental Consultation & Checkup',
      visitDate: String(body.visitDate || today).trim().slice(0, 20) || today,
      followUpDate: String(body.followUpDate ?? addDaysIso(today, 11))
        .trim()
        .slice(0, 20),
      followUpReason: String(body.followUpReason || 'Follow-Up Review')
        .trim()
        .slice(0, 120),
      prescriptions: sanitizePrescriptions(body.prescriptions),
      notes: String(body.notes || '').trim().slice(0, 240),
      day0Sent: Boolean(body.day0Sent),
      reminderSent: Boolean(body.reminderSent),
      reminderSentAt: body.reminderSentAt
        ? String(body.reminderSentAt).slice(0, 20)
        : undefined,
      status,
      createdAt: new Date().toISOString(),
    };

    db.visits = [visit, ...db.visits];
    saveDatabase(db);
    broadcast({ type: 'visit:created', visit });

    res.status(201).json({ visit });
  });

  // PROTECTED REST API: Update visit
  app.put('/api/visits/:id', requireStaffAuth, async (req, res) => {
    const id = String(req.params.id || '').trim();
    const idx = db.visits.findIndex((v) => v.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Visit not found.' });
      return;
    }

    const current = db.visits[idx];
    const body = (req.body || {}) as Record<string, unknown>;

    const nextName =
      body.patientName !== undefined
        ? String(body.patientName).trim().slice(0, 80)
        : current.patientName;
    const nextPhone =
      body.phone !== undefined
        ? String(body.phone).replace(/\D/g, '').slice(-10)
        : current.phone;

    if (nextName.length < 2 || nextPhone.length !== 10) {
      res
        .status(400)
        .json({ error: 'Valid patient name and 10-digit phone required.' });
      return;
    }

    const rawStatus =
      body.status !== undefined ? String(body.status) : current.status;
    const nextStatus: PatientVisit['status'] =
      rawStatus === 'waiting' || rawStatus === 'active' || rawStatus === 'completed'
        ? rawStatus
        : current.status;

    const updated: PatientVisit = {
      ...current,
      patientName: nextName,
      phone: nextPhone,
      ageGender:
        body.ageGender !== undefined
          ? String(body.ageGender).trim().slice(0, 30) || 'Adult'
          : current.ageGender,
      toothRef:
        body.toothRef !== undefined
          ? String(body.toothRef).trim().slice(0, 80)
          : current.toothRef,
      diagnosis:
        body.diagnosis !== undefined
          ? String(body.diagnosis).trim().slice(0, 140) || current.diagnosis
          : current.diagnosis,
      followUpDate:
        body.followUpDate !== undefined
          ? String(body.followUpDate).trim().slice(0, 20)
          : current.followUpDate,
      followUpReason:
        body.followUpReason !== undefined
          ? String(body.followUpReason).trim().slice(0, 120)
          : current.followUpReason,
      prescriptions:
        body.prescriptions !== undefined
          ? sanitizePrescriptions(body.prescriptions)
          : current.prescriptions,
      notes:
        body.notes !== undefined
          ? String(body.notes).trim().slice(0, 240)
          : current.notes,
      day0Sent:
        body.day0Sent !== undefined ? Boolean(body.day0Sent) : current.day0Sent,
      reminderSent:
        body.reminderSent !== undefined
          ? Boolean(body.reminderSent)
          : current.reminderSent,
      reminderSentAt:
        body.reminderSentAt !== undefined
          ? String(body.reminderSentAt).slice(0, 20)
          : current.reminderSentAt,
      status: nextStatus,
    };

    db.visits = db.visits.map((v) => (v.id === id ? updated : v));
    saveDatabase(db);
    broadcast({ type: 'visit:updated', visit: updated });

    // Optional server-side Cloud WhatsApp API Webhook trigger (SSRF-guarded HTTPS only)
    let webhookMessage = '';
    if (
      body.triggerWebhook === true &&
      db.settings.mode === 'cloud_webhook' &&
      isSafeExternalWebhookUrl(db.settings.webhookUrl)
    ) {
      try {
        const hookRes = await fetch(db.settings.webhookUrl.trim(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
          body: JSON.stringify({
            event: 'dental_visit_created',
            clinic: CLINIC_CONFIG.clinicName,
            visit: updated,
            day0Message: buildDay0WhatsappText(
              updated,
              db.settings.clinicDoctorName
            ),
            reminderScheduleDate: updated.followUpDate
              ? addDaysIso(updated.followUpDate, -3)
              : null,
            reminderMessage: updated.followUpDate
              ? buildReminderWhatsappText(updated)
              : null,
          }),
        });
        webhookMessage = hookRes.ok
          ? 'Synced to Cloud WhatsApp Webhook successfully.'
          : 'Webhook returned a non-200 status — use the WhatsApp send button below.';
      } catch {
        webhookMessage =
          'Could not reach webhook URL — send directly via the WhatsApp button below.';
      }
    }

    res.json({ visit: updated, webhookMessage });
  });

  // PROTECTED REST API: Delete visit
  app.delete('/api/visits/:id', requireStaffAuth, (req, res) => {
    const id = String(req.params.id || '').trim();
    db.visits = db.visits.filter((v) => v.id !== id);
    saveDatabase(db);
    broadcast({ type: 'visit:deleted', id });
    res.json({ ok: true, id });
  });

  // PROTECTED REST API: Reset demo visits
  app.post('/api/visits/reset', requireStaffAuth, (_req, res) => {
    db.visits = buildInitialVisits();
    saveDatabase(db);
    broadcast({
      type: 'state:sync',
      visits: db.visits,
      settings: db.settings,
      presence: getPresence(),
    });
    res.json({ visits: db.visits });
  });

  // PROTECTED REST API: Update doctor/automation settings
  app.put('/api/settings', requireStaffAuth, (req, res) => {
    const body = (req.body || {}) as Partial<AutomationConfig>;
    const rawWebhook = String(body.webhookUrl ?? db.settings.webhookUrl)
      .trim()
      .slice(0, 300);

    if (
      body.mode === 'cloud_webhook' &&
      rawWebhook &&
      !isSafeExternalWebhookUrl(rawWebhook)
    ) {
      res.status(400).json({
        error:
          'Webhook URL must use HTTPS and point to a public external endpoint.',
      });
      return;
    }

    db.settings = {
      mode:
        body.mode === 'cloud_webhook' ? 'cloud_webhook' : 'whatsapp_direct',
      webhookUrl: rawWebhook,
      clinicDoctorName:
        String(body.clinicDoctorName ?? db.settings.clinicDoctorName)
          .trim()
          .slice(0, 80) || CLINIC_CONFIG.doctorDefault,
      doctorDegree:
        String(body.doctorDegree ?? db.settings.doctorDegree)
          .trim()
          .slice(0, 100) || CLINIC_CONFIG.degreeDefault,
    };
    saveDatabase(db);
    broadcast({ type: 'settings:updated', settings: db.settings });
    res.json({ settings: db.settings });
  });

  // PROTECTED REST API: Gemini Voice-to-Rx (transcribes audio & structures Rx JSON)
  app.post('/api/rx/voice-parse', requireStaffAuth, async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(voiceParseAttempts, ip, 30, 10 * 60 * 1000)) {
      res
        .status(429)
        .json({ error: 'Too many voice requests. Please wait a few minutes.' });
      return;
    }

    if (!ai) {
      res.status(503).json({
        error:
          'Voice AI is not configured yet. Please check GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as {
      audioBase64?: unknown;
      mimeType?: unknown;
      transcript?: unknown;
    };

    let transcriptText =
      typeof body.transcript === 'string' ? body.transcript.trim().slice(0, 2000) : '';

    try {
      if (!transcriptText && typeof body.audioBase64 === 'string') {
        const rawBase64 = body.audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
        if (!rawBase64 || rawBase64.length > 7_000_000) {
          res.status(400).json({ error: 'Audio clip is empty or too large.' });
          return;
        }

        const rawMime =
          typeof body.mimeType === 'string' ? body.mimeType.split(';')[0].trim().toLowerCase() : 'audio/webm';
        const allowedMimes = new Set([
          'audio/webm',
          'audio/mp4',
          'audio/ogg',
          'audio/wav',
          'audio/mpeg',
          'audio/mp3',
          'audio/aac',
        ]);
        const safeMime = allowedMimes.has(rawMime) ? rawMime : 'audio/webm';

        const transcribeRes = await ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: safeMime,
                  data: rawBase64,
                },
              },
              {
                text: 'Transcribe this Indian dental clinic doctor dictation accurately in English/Hinglish. Preserve exact medicine names, dosages (e.g., 1-0-1), duration days, tooth location, and follow-up days.',
              },
            ],
          },
        });

        transcriptText = (transcribeRes.text || '').trim();
      }

      if (!transcriptText) {
        res.status(400).json({
          error: 'Could not hear speech clearly. Please speak closer to the mic and try again.',
        });
        return;
      }

      const structureRes = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Convert this Indian dental doctor's dictation into a clean structured digital prescription JSON.\n\nDictation: "${transcriptText}"`,
        config: {
          systemInstruction:
            'You are a dental prescription assistant in India. Extract toothRef (e.g., "#46 Lower Right" or "#11 Front Upper", empty string if not mentioned), concise diagnosis/procedure name, medicines array with standard Indian dental medicine spelling (e.g., "Tab. Amoxyclav 625mg", "Tab. Zerodol-SP", "Tab. Pan-D", "Tab. Metrogyl 400mg", "Chlorhexidine Mouthwash"), dosage format like "1-0-1" or "1-0-0", days like "5 Days", instruction like "After Meal" or "Before Breakfast", followUpDays integer (0 if no follow-up mentioned, e.g., 10 for "das din baad" / "10 days"), followUpReason (short string), and notes (diet/care advice). Leave unmentioned fields empty.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              toothRef: { type: Type.STRING },
              diagnosis: { type: Type.STRING },
              prescriptions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    medicine: { type: Type.STRING },
                    dosage: { type: Type.STRING },
                    days: { type: Type.STRING },
                    instruction: { type: Type.STRING },
                  },
                },
              },
              followUpDays: { type: Type.INTEGER },
              followUpReason: { type: Type.STRING },
              notes: { type: Type.STRING },
            },
          },
        },
      });

      const parsedRaw = JSON.parse((structureRes.text || '{}').trim()) as {
        toothRef?: string;
        diagnosis?: string;
        prescriptions?: unknown[];
        followUpDays?: number;
        followUpReason?: string;
        notes?: string;
      };

      const cleanMeds = sanitizePrescriptions(parsedRaw.prescriptions);
      const daysInt =
        typeof parsedRaw.followUpDays === 'number' &&
        Number.isFinite(parsedRaw.followUpDays) &&
        parsedRaw.followUpDays > 0 &&
        parsedRaw.followUpDays <= 365
          ? Math.round(parsedRaw.followUpDays)
          : 0;

      res.json({
        transcript: transcriptText,
        rx: {
          toothRef: String(parsedRaw.toothRef || '').trim().slice(0, 80),
          diagnosis: String(parsedRaw.diagnosis || '').trim().slice(0, 140),
          prescriptions: cleanMeds,
          followUpDays: daysInt,
          followUpReason: String(parsedRaw.followUpReason || '').trim().slice(0, 120),
          notes: String(parsedRaw.notes || '').trim().slice(0, 240),
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voice AI error';
      res.status(502).json({
        error: msg.includes('API_KEY') || msg.includes('PERMISSION_DENIED')
          ? 'Please verify GEMINI_API_KEY in Settings > Secrets.'
          : 'Could not process voice dictation right now. Please try again.',
      });
    }
  });

  // PROTECTED REST API: Gemini Voice-to-Rx (transcribes audio & structures Rx JSON)
  app.post('/api/rx/voice-parse', requireStaffAuth, async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(voiceParseAttempts, ip, 30, 10 * 60 * 1000)) {
      res
        .status(429)
        .json({ error: 'Too many voice requests. Please wait a few minutes.' });
      return;
    }

    if (!ai) {
      res.status(503).json({
        error:
          'Voice AI is not configured yet. Please check GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as {
      audioBase64?: unknown;
      mimeType?: unknown;
      transcript?: unknown;
    };

    let transcriptText =
      typeof body.transcript === 'string' ? body.transcript.trim().slice(0, 2000) : '';

    try {
      if (!transcriptText && typeof body.audioBase64 === 'string') {
        const rawBase64 = body.audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
        if (!rawBase64 || rawBase64.length > 7_000_000) {
          res.status(400).json({ error: 'Audio clip is empty or too large.' });
          return;
        }

        const rawMime =
          typeof body.mimeType === 'string' ? body.mimeType.split(';')[0].trim().toLowerCase() : 'audio/webm';
        const allowedMimes = new Set([
          'audio/webm',
          'audio/mp4',
          'audio/ogg',
          'audio/wav',
          'audio/mpeg',
          'audio/mp3',
          'audio/aac',
        ]);
        const safeMime = allowedMimes.has(rawMime) ? rawMime : 'audio/webm';

        const transcribeRes = await ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: safeMime,
                  data: rawBase64,
                },
              },
              {
                text: 'Transcribe this Indian dental clinic doctor dictation accurately in English/Hinglish. Preserve exact medicine names, dosages (e.g., 1-0-1), duration days, tooth location, and follow-up days.',
              },
            ],
          },
        });

        transcriptText = (transcribeRes.text || '').trim();
      }

      if (!transcriptText) {
        res.status(400).json({
          error: 'Could not hear speech clearly. Please speak closer to the mic and try again.',
        });
        return;
      }

      const structureRes = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Convert this Indian dental doctor's dictation into a clean structured digital prescription JSON.\n\nDictation: "${transcriptText}"`,
        config: {
          systemInstruction:
            'You are a dental prescription assistant in India. Extract toothRef (e.g., "#46 Lower Right" or "#11 Front Upper", empty string if not mentioned), concise diagnosis/procedure name, medicines array with standard Indian dental medicine spelling (e.g., "Tab. Amoxyclav 625mg", "Tab. Zerodol-SP", "Tab. Pan-D", "Tab. Metrogyl 400mg", "Chlorhexidine Mouthwash"), dosage format like "1-0-1" or "1-0-0", days like "5 Days", instruction like "After Meal" or "Before Breakfast", followUpDays integer (0 if no follow-up mentioned, e.g., 10 for "das din baad" / "10 days"), followUpReason (short string), and notes (diet/care advice). Leave unmentioned fields empty.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              toothRef: { type: Type.STRING },
              diagnosis: { type: Type.STRING },
              prescriptions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    medicine: { type: Type.STRING },
                    dosage: { type: Type.STRING },
                    days: { type: Type.STRING },
                    instruction: { type: Type.STRING },
                  },
                },
              },
              followUpDays: { type: Type.INTEGER },
              followUpReason: { type: Type.STRING },
              notes: { type: Type.STRING },
            },
          },
        },
      });

      const parsedRaw = JSON.parse((structureRes.text || '{}').trim()) as {
        toothRef?: string;
        diagnosis?: string;
        prescriptions?: unknown[];
        followUpDays?: number;
        followUpReason?: string;
        notes?: string;
      };

      const cleanMeds = sanitizePrescriptions(parsedRaw.prescriptions);
      const daysInt =
        typeof parsedRaw.followUpDays === 'number' &&
        Number.isFinite(parsedRaw.followUpDays) &&
        parsedRaw.followUpDays > 0 &&
        parsedRaw.followUpDays <= 365
          ? Math.round(parsedRaw.followUpDays)
          : 0;

      res.json({
        transcript: transcriptText,
        rx: {
          toothRef: String(parsedRaw.toothRef || '').trim().slice(0, 80),
          diagnosis: String(parsedRaw.diagnosis || '').trim().slice(0, 140),
          prescriptions: cleanMeds,
          followUpDays: daysInt,
          followUpReason: String(parsedRaw.followUpReason || '').trim().slice(0, 120),
          notes: String(parsedRaw.notes || '').trim().slice(0, 240),
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voice AI error';
      res.status(502).json({
        error: msg.includes('API_KEY') || msg.includes('PERMISSION_DENIED')
          ? 'Please verify GEMINI_API_KEY in Settings > Secrets.'
          : 'Could not process voice dictation right now. Please try again.',
      });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Dev Dental Clinic server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Dev Dental Clinic server:', err);
  process.exit(1);
});
