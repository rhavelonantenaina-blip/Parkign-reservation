import { ReservationRecord, SmsReminderConfig } from '../domain/types';

const GUEST_STORAGE_KEY = 'parkgrid_guest_reservations_v1';

export function loadGuestReservations(): ReservationRecord[] {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ReservationRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveGuestReservation(record: ReservationRecord): ReservationRecord[] {
  const existing = loadGuestReservations();
  const next = [record, ...existing].slice(0, 20);
  try {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function updateGuestReservationSmsReminder(
  reservationId: string,
  smsReminder: SmsReminderConfig,
): ReservationRecord[] {
  const existing = loadGuestReservations();
  const next = existing.map((item) =>
    item.id === reservationId ? { ...item, smsReminder } : item,
  );
  try {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}
