import { ReservationRecord, SmsReminderConfig } from '../domain/types';

const GUEST_STORAGE_KEY = 'parkgrid_guest_reservations_v1';

export function loadGuestReservations(): ReservationRecord[] {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ReservationRecord => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        ...item,
        id: String(item.id || item.confirmationCode || Math.random()),
        confirmationCode: String(item.confirmationCode || 'PRK-LOCAL'),
        garageId: String(item.garageId || ''),
        garageName: String(item.garageName || 'Parking ParkGrid'),
        reservationDate: String(item.reservationDate || ''),
        spots: Array.isArray(item.spots) ? item.spots : [],
        totalHours: Number(item.totalHours) || 1,
        totalAmount: Number(item.totalAmount) || 0,
        status:
          item.status === 'cancelled' || item.status === 'completed'
            ? item.status
            : 'active',
        paymentSummary: {
          cardholderName: item.paymentSummary?.cardholderName || 'Client ParkGrid',
          last4: item.paymentSummary?.last4 || '0000',
          expiry: item.paymentSummary?.expiry || '1229',
          receiptEmail: item.paymentSummary?.receiptEmail || '',
        },
        isGuest: true,
      }));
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
