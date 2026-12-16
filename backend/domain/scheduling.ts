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

export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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
  if (!spots.length) return { allowed: false, minutesUntilStart: 0 };
  const earliestSlot = Math.min(...spots.map((s) => s.startSlot));
  const [y, m, d] = reservationDate.split('-').map(Number);
  const hours = Math.floor((earliestSlot * 30) / 60);
  const mins = (earliestSlot * 30) % 60;
  const startDate = new Date(y, m - 1, d, hours, mins, 0, 0);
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
  const [y, m, d] = reservationDate.split('-').map(Number);
  const earliestSlot = spots.length ? Math.min(...spots.map((s) => s.startSlot)) : 0;
  const latestEndSlot = spots.length ? Math.max(...spots.map((s) => s.endSlot)) : 1;

  const startHour = Math.floor((earliestSlot * 30) / 60);
  const startMin = (earliestSlot * 30) % 60;
  const startMs = new Date(y, m - 1, d, startHour, startMin, 0, 0).getTime();

  const endHour = Math.floor((latestEndSlot * 30) / 60);
  const endMin = (latestEndSlot * 30) % 60;
  const endMs = new Date(y, m - 1, d, endHour, endMin, 0, 0).getTime();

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
