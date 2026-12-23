import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AuthUserSummary,
  buildLockId,
  compareReservationsDesc,
  GARAGES,
  getDefaultInspectWindow,
  getTodayDateString,
  hasSpotConflict,
  isBookingWindowPast,
  loadGuestReservations,
  mergeCatalogWithCloudGarages,
  ParkingGarage,
  ReservationRecord,
  SpotLockRecord,
  SpotSelection,
  subscribeCloudGarages,
  subscribeGarageSpotLocks,
  subscribeUserReservations,
} from '@backend';

export function useParkingData(authReady: boolean, user: AuthUserSummary | null) {
  const [cloudGarages, setCloudGarages] = useState<ParkingGarage[]>([]);
  const [selectedGarageId, setSelectedGarageId] = useState<string>(GARAGES[0].id);
  const [reservationDate, setReservationDate] = useState<string>(() =>
    getTodayDateString(),
  );
  const [inspectWindow, setInspectWindow] = useState<{
    startSlot: number;
    endSlot: number;
  }>(() => getDefaultInspectWindow(getTodayDateString()));
  const [cart, setCart] = useState<SpotSelection[]>([]);
  const [activeLocks, setActiveLocks] = useState<SpotLockRecord[]>([]);
  const [cloudReservations, setCloudReservations] = useState<ReservationRecord[]>([]);
  const [guestReservations, setGuestReservations] = useState<ReservationRecord[]>(() =>
    loadGuestReservations(),
  );
  const [reservationsLoading, setReservationsLoading] = useState<boolean>(false);
  const [reservationsError, setReservationsError] = useState<string | null>(null);
  const [locksError, setLocksError] = useState<string | null>(null);
  const [cartSyncNotice, setCartSyncNotice] = useState<string | null>(null);
  const [syncNonce, setSyncNonce] = useState<number>(0);

  useEffect(() => {
    return subscribeCloudGarages((rows) => {
      setCloudGarages(rows);
    });
  }, [syncNonce]);

  const garages = useMemo(
    () => mergeCatalogWithCloudGarages(cloudGarages, false),
    [cloudGarages],
  );

  const allGarages = useMemo(
    () => mergeCatalogWithCloudGarages(cloudGarages, true),
    [cloudGarages],
  );

  const selectedGarage = useMemo(() => {
    return (
      garages.find((g) => g.id === selectedGarageId) ||
      garages[0] ||
      GARAGES[0]
    );
  }, [garages, selectedGarageId]);

  useEffect(() => {
    setLocksError(null);
    return subscribeGarageSpotLocks(
      selectedGarage.id,
      reservationDate,
      (locks) => {
        setLocksError(null);
        setActiveLocks(locks);
      },
      (err) => {
        setLocksError(err.message);
      },
    );
  }, [selectedGarage.id, reservationDate, syncNonce]);

  useEffect(() => {
    if (!authReady || !user?.uid) {
      setCloudReservations([]);
      setReservationsLoading(false);
      setReservationsError(null);
      return;
    }

    setReservationsLoading(true);
    setReservationsError(null);

    return subscribeUserReservations(
      user.uid,
      (rows) => {
        setReservationsError(null);
        setReservationsLoading(false);
        setCloudReservations(rows);
      },
      (err) => {
        setReservationsLoading(false);
        setReservationsError(err.message);
      },
    );
  }, [authReady, user?.uid, syncNonce]);

  // Synchronize cart in real time when spotLocks or garage status updates
  useEffect(() => {
    if (cart.length === 0) return;

    if ((selectedGarage.status ?? 'active') === 'maintenance') {
      setCart([]);
      setCartSyncNotice(
        `${selectedGarage.name} vient de passer en maintenance. Votre sélection a été réinitialisée.`,
      );
      return;
    }

    const conflictedSpots = cart
      .filter((item) =>
        hasSpotConflict(activeLocks, item.spotNumber, item.startSlot, item.endSlot),
      )
      .map((item) => `#${String(item.spotNumber).padStart(2, '0')}`);

    if (conflictedSpots.length > 0) {
      setCart((prev) =>
        prev.filter(
          (item) =>
            !hasSpotConflict(activeLocks, item.spotNumber, item.startSlot, item.endSlot),
        ),
      );
      setCartSyncNotice(
        `Place(s) ${conflictedSpots.join(', ')} réservée(s) entre-temps et retirée(s) du panier.`,
      );
    }
  }, [activeLocks, cart, selectedGarage.id, selectedGarage.name, selectedGarage.status]);

  const selectGarage = useCallback(
    (garage: ParkingGarage) => {
      if (garage.id !== selectedGarage.id) {
        setSelectedGarageId(garage.id);
        setCart([]);
        setCartSyncNotice(null);
      }
    },
    [selectedGarage.id],
  );

  const changeDate = useCallback(
    (nextDate: string) => {
      if (!nextDate) return;
      setReservationDate(nextDate);
      setCart([]);
      setCartSyncNotice(null);
      if (isBookingWindowPast(nextDate, inspectWindow.endSlot)) {
        setInspectWindow(getDefaultInspectWindow(nextDate));
      }
    },
    [inspectWindow.endSlot],
  );

  const refreshGuestReservations = useCallback(() => {
    setGuestReservations(loadGuestReservations());
  }, []);

  const dismissCartSyncNotice = useCallback(() => {
    setCartSyncNotice(null);
  }, []);

  const retrySync = useCallback(() => {
    setSyncNonce((n) => n + 1);
  }, []);

  const handlePaymentSuccess = useCallback(
    (receipt: ReservationRecord) => {
      setCart([]);
      setCartSyncNotice(null);
      if (receipt.isGuest) {
        setGuestReservations(loadGuestReservations());
        return;
      }

      setCloudReservations((prev) => {
        const filtered = prev.filter((r) => r.id !== receipt.id);
        return [receipt, ...filtered].sort(compareReservationsDesc);
      });

      if (
        receipt.garageId === selectedGarage.id &&
        receipt.reservationDate === reservationDate
      ) {
        setActiveLocks((prev) => {
          const newLocks: SpotLockRecord[] = receipt.spots.map((s) => ({
            lockId: buildLockId(
              receipt.garageId,
              receipt.reservationDate,
              s.spotNumber,
              receipt.id,
            ),
            reservationId: receipt.id,
            userId: receipt.userId,
            garageId: receipt.garageId,
            reservationDate: receipt.reservationDate,
            spotNumber: s.spotNumber,
            startSlot: s.startSlot,
            endSlot: s.endSlot,
            status: 'reserved',
          }));
          const newIds = new Set(newLocks.map((l) => l.lockId));
          return [...prev.filter((l) => !newIds.has(l.lockId)), ...newLocks];
        });
      }
    },
    [reservationDate, selectedGarage.id],
  );

  const applyReservationUpdate = useCallback(
    (updated: ReservationRecord) => {
      if (updated.isGuest) {
        setGuestReservations(loadGuestReservations());
        return;
      }

      setCloudReservations((prev) => {
        const exists = prev.some((r) => r.id === updated.id);
        const next = exists
          ? prev.map((r) => (r.id === updated.id ? updated : r))
          : [updated, ...prev];
        return [...next].sort(compareReservationsDesc);
      });

      if (
        updated.garageId === selectedGarage.id &&
        updated.reservationDate === reservationDate
      ) {
        setActiveLocks((prev) => {
          if (updated.status !== 'active') {
            return prev.filter((l) => l.reservationId !== updated.id);
          }
          const spotsByNum = new Map(
            updated.spots.map((s) => [s.spotNumber, s]),
          );
          return prev.map((lock) => {
            if (lock.reservationId !== updated.id) return lock;
            const matched = spotsByNum.get(lock.spotNumber);
            return matched
              ? { ...lock, startSlot: matched.startSlot, endSlot: matched.endSlot }
              : lock;
          });
        });
      }
    },
    [reservationDate, selectedGarage.id],
  );

  return {
    garages,
    allGarages,
    cloudGarages,
    selectedGarage,
    reservationDate,
    inspectWindow,
    cart,
    activeLocks,
    cloudReservations,
    guestReservations,
    reservationsLoading,
    reservationsError,
    locksError,
    cartSyncNotice,
    setInspectWindow,
    setCart,
    selectGarage,
    changeDate,
    refreshGuestReservations,
    dismissCartSyncNotice,
    retrySync,
    handlePaymentSuccess,
    applyReservationUpdate,
  };
}
