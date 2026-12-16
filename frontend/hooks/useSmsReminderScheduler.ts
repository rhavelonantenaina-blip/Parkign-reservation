import { useCallback, useEffect, useRef, useState } from 'react';
import {
  dispatchAndMarkSmsReminder,
  getReservationExpirationTiming,
  Lang,
  ReservationRecord,
} from '@backend';

export interface SmsExpirationAlert {
  reservationId: string;
  confirmationCode: string;
  garageName: string;
  endTimeLabel: string;
  minutesRemaining: number;
  phoneNumber: string;
  provider: string;
}

export function useSmsReminderScheduler(params: {
  reservations: ReservationRecord[];
  lang: Lang;
  onGuestSync: () => void;
}) {
  const { reservations, lang, onGuestSync } = params;
  const [dueAlerts, setDueAlerts] = useState<SmsExpirationAlert[]>([]);
  const processingRef = useRef<Set<string>>(new Set());

  const checkDueReminders = useCallback(async () => {
    const nowMs = Date.now();
    for (const res of reservations) {
      if (res.status !== 'active') continue;
      const reminder = res.smsReminder;
      if (!reminder || !reminder.enabled || reminder.status !== 'scheduled') continue;

      const timing = getReservationExpirationTiming(
        res.reservationDate,
        res.spots,
        reminder.leadMinutes || 15,
        nowMs,
        lang === 'fr',
      );
      if (!timing.isDueForSms) continue;

      const flightKey = `${res.id}:${timing.endMs}`;
      if (processingRef.current.has(flightKey)) continue;
      processingRef.current.add(flightKey);

      try {
        const outcome = await dispatchAndMarkSmsReminder({
          reservation: res,
          lang,
        });
        if (outcome) {
          if (res.isGuest) {
            onGuestSync();
          }
          setDueAlerts((prev) => {
            if (prev.some((a) => a.reservationId === res.id)) return prev;
            return [
              {
                reservationId: res.id,
                confirmationCode: res.confirmationCode,
                garageName: res.garageName,
                endTimeLabel: timing.endTimeLabel,
                minutesRemaining: Math.max(1, timing.minutesUntilEnd),
                phoneNumber: outcome.formattedPhone,
                provider: outcome.provider,
              },
              ...prev,
            ];
          });

          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            try {
              const title =
                lang === 'fr'
                  ? `Expiration dans ${Math.max(1, timing.minutesUntilEnd)} min · ${res.confirmationCode}`
                  : `Expires in ${Math.max(1, timing.minutesUntilEnd)} min · ${res.confirmationCode}`;
              const body =
                lang === 'fr'
                  ? `Votre stationnement à ${res.garageName} se termine à ${timing.endTimeLabel}. SMS envoyé au ${outcome.formattedPhone}.`
                  : `Your parking at ${res.garageName} ends at ${timing.endTimeLabel}. SMS dispatched to ${outcome.formattedPhone}.`;
              new Notification(title, { body });
            } catch {
              // Ignore browser notification restrictions
            }
          }
        }
      } finally {
        processingRef.current.delete(flightKey);
      }
    }
  }, [reservations, lang, onGuestSync]);

  useEffect(() => {
    void checkDueReminders();
    const timer = window.setInterval(() => {
      void checkDueReminders();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [checkDueReminders]);

  const dismissAlert = useCallback((reservationId: string) => {
    setDueAlerts((prev) => prev.filter((a) => a.reservationId !== reservationId));
  }, []);

  return {
    dueAlerts,
    dismissAlert,
  };
}
