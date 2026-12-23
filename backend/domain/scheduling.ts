import { SpotLockRecord, SpotSelection } from './types';

/**
 * 48 créneaux de 30 minutes (0 = 00:00 .. 47 = 23:30).
 */
export function slotToLabel(slot: number, use24h = true): string {
  const totalMinutes = slot * 30;
  const hours24 = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const minStr = minutes === 0 ? '00' : '30';

  if (use24h) {
    return `${String(hours24).padStart(2, '0')}:${minStr}`;
  }

  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${minStr}${period}`;
}

export function getTodayDateString(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentHalfHourSlot(now = new Date()): number {
  const totalMinutes = now.getHours() * 60 + now.getMinutes();
  return Math.max(0, Math.min(46, Math.floor(totalMinutes / 30)));
}

export function getDefaultInspectWindow(
  reservationDate: string,
  now = new Date(),
): { startSlot: number; endSlot: number } {
  const today = getTodayDateString(now);
  if (reservationDate === today) {
    const currentSlot = getCurrentHalfHourSlot(now);
    const startSlot = Math.min(45, currentSlot);
    const endSlot = Math.min(47, Math.max(startSlot + 1, startSlot + 4));
    return { startSlot, endSlot };
  }
  return { startSlot: 18, endSlot: 24 };
}

export function isBookingWindowPast(
  reservationDate: string,
  endSlot: number,
  now = new Date(),
): boolean {
  const parsed = parseReservationDateParts(reservationDate);
  if (!parsed) return false;
  const { y, m, d } = parsed;
  const endHour = Math.floor((endSlot * 30) / 60);
  const endMin = (endSlot * 30) % 60;
  const endMs = new Date(y, m - 1, d, endHour, endMin, 0, 0).getTime();
  return endMs <= now.getTime();
}

function parseReservationDateParts(
  reservationDate: string,
): { y: number; m: number; d: number } | null {
  if (typeof reservationDate !== 'string') return null;
  const match = reservationDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d) || m < 1 || m > 12 || d < 1 || d > 31) {
    return null;
  }
  return { y, m, d };
}

export function slotsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function hasSpotConflict(
  locks: SpotLockRecord[],
  spotNumber: number,
  startSlot: number,
  endSlot: number,
  ignoreReservationId?: string,
): boolean {
  return locks.some(
    (lock) =>
      lock.status === 'reserved' &&
      lock.spotNumber === spotNumber &&
      lock.reservationId !== ignoreReservationId &&
      slotsOverlap(startSlot, endSlot, lock.startSlot, lock.endSlot),
  );
}

/**
 * Règle d'annulation T - 1 h issue du cahier des charges.
 */
export function getCancellationEligibility(
  reservationDate: string,
  spots: SpotSelection[],
): { allowed: boolean; minutesUntilStart: number } {
  const safeSpots = Array.isArray(spots) ? spots : [];
  if (!safeSpots.length) return { allowed: false, minutesUntilStart: 0 };
  const parsed = parseReservationDateParts(reservationDate);
  if (!parsed) return { allowed: false, minutesUntilStart: 0 };

  const earliestSlot = Math.min(...safeSpots.map((s) => Number(s.startSlot) || 0));
  const hours = Math.floor((earliestSlot * 30) / 60);
  const mins = (earliestSlot * 30) % 60;
  const startDate = new Date(parsed.y, parsed.m - 1, parsed.d, hours, mins, 0, 0);
  const diffMs = startDate.getTime() - Date.now();
  const minutesUntilStart = Math.floor(diffMs / 60000);

  return {
    allowed: minutesUntilStart >= 60,
    minutesUntilStart,
  };
}

export function generateConfirmationCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `PRK-${suffix}`;
}

export interface ReservationExpirationTiming {
  startMs: number;
  endMs: number;
  reminderAtMs: number;
  endTimeLabel: string;
  reminderTimeLabel: string;
  minutesUntilEnd: number;
  minutesUntilReminder: number;
  isDueForSms: boolean;
  isExpired: boolean;
}

export function getReservationExpirationTiming(
  reservationDate: string,
  spots: SpotSelection[],
  leadMinutes = 15,
  nowMs = Date.now(),
  use24h = true,
): ReservationExpirationTiming {
  const parsed = parseReservationDateParts(reservationDate) ?? {
    y: new Date(nowMs).getFullYear(),
    m: new Date(nowMs).getMonth() + 1,
    d: new Date(nowMs).getDate(),
  };
  const safeSpots = Array.isArray(spots) ? spots : [];
  const earliestSlot = safeSpots.length
    ? Math.min(...safeSpots.map((s) => Number(s.startSlot) || 0))
    : 0;
  const latestEndSlot = safeSpots.length
    ? Math.max(...safeSpots.map((s) => Number(s.endSlot) || 1))
    : 1;

  const startHour = Math.floor((earliestSlot * 30) / 60);
  const startMin = (earliestSlot * 30) % 60;
  const startMs = new Date(parsed.y, parsed.m - 1, parsed.d, startHour, startMin, 0, 0).getTime();

  const endHour = Math.floor((latestEndSlot * 30) / 60);
  const endMin = (latestEndSlot * 30) % 60;
  const endMs = new Date(parsed.y, parsed.m - 1, parsed.d, endHour, endMin, 0, 0).getTime();

  const reminderAtMs = endMs - leadMinutes * 60_000;
  const reminderDate = new Date(reminderAtMs);
  const rHour = reminderDate.getHours();
  const rMin = reminderDate.getMinutes();

  const reminderTimeLabel = use24h
    ? `${String(rHour).padStart(2, '0')}:${String(rMin).padStart(2, '0')}`
    : `${rHour % 12 === 0 ? 12 : rHour % 12}:${String(rMin).padStart(2, '0')}${rHour >= 12 ? 'PM' : 'AM'}`;

  const endTimeLabel = slotToLabel(latestEndSlot, use24h);
  const minutesUntilEnd = Math.ceil((endMs - nowMs) / 60_000);
  const minutesUntilReminder = Math.ceil((reminderAtMs - nowMs) / 60_000);

  return {
    startMs,
    endMs,
    reminderAtMs,
    endTimeLabel,
    reminderTimeLabel,
    minutesUntilEnd,
    minutesUntilReminder,
    isDueForSms: nowMs >= reminderAtMs && nowMs < endMs,
    isExpired: nowMs >= endMs,
  };
}
