import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AuthUserSummary,
  GARAGES,
  getTodayDateString,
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
  const [reservationDate, setReservationDate] = useState<string>(getTodayDateString());
  const [inspectWindow, setInspectWindow] = useState<{
    startSlot: number;
    endSlot: number;
  }>({ startSlot: 18, endSlot: 24 });
  const [cart, setCart] = useState<SpotSelection[]>([]);
  const [activeLocks, setActiveLocks] = useState<SpotLockRecord[]>([]);
  const [cloudReservations, setCloudReservations] = useState<ReservationRecord[]>([]);
  const [guestReservations, setGuestReservations] = useState<ReservationRecord[]>(() =>
    loadGuestReservations(),
  );

  useEffect(() => {
    return subscribeCloudGarages((rows) => {
      setCloudGarages(rows);
    });
  }, []);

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
    return subscribeGarageSpotLocks(
      selectedGarage.id,
      reservationDate,
      (locks) => {
        setActiveLocks(locks);
      },
    );
  }, [selectedGarage.id, reservationDate]);

  useEffect(() => {
    if (!authReady || !user?.uid) {
      setCloudReservations([]);
      return;
    }
    return subscribeUserReservations(user.uid, (rows) => {
      setCloudReservations(rows);
    });
  }, [authReady, user?.uid]);

  const selectGarage = useCallback(
    (garage: ParkingGarage) => {
      if (garage.id !== selectedGarage.id) {
        setSelectedGarageId(garage.id);
        setCart([]);
      }
    },
    [selectedGarage.id],
  );

  const changeDate = useCallback((nextDate: string) => {
    setReservationDate(nextDate);
    setCart([]);
  }, []);

  const refreshGuestReservations = useCallback(() => {
    setGuestReservations(loadGuestReservations());
  }, []);

  const handlePaymentSuccess = useCallback((receipt: ReservationRecord) => {
    setCart([]);
    if (receipt.isGuest) {
      setGuestReservations(loadGuestReservations());
    }
  }, []);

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
    setInspectWindow,
    setCart,
    selectGarage,
    changeDate,
    refreshGuestReservations,
    handlePaymentSuccess,
  };
}
