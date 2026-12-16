import { useCallback, useState } from 'react';
import {
  DriverPreferences,
  loadDriverPreferences,
  PaymentChannel,
  saveDriverPreferences,
  toggleFavoriteGarage,
  VehicleCategory,
} from '@backend';

export function useDriverPrefs() {
  const [prefs, setPrefs] = useState<DriverPreferences>(() =>
    loadDriverPreferences(),
  );

  const toggleFavorite = useCallback((garageId: string) => {
    setPrefs((prev) => toggleFavoriteGarage(prev, garageId));
  }, []);

  const updateVehicle = useCallback(
    (vehicleType: VehicleCategory, plateNumber: string) => {
      setPrefs((prev) =>
        saveDriverPreferences({
          ...prev,
          vehicleType,
          plateNumber: plateNumber.toUpperCase().slice(0, 16),
        }),
      );
    },
    [],
  );

  const updatePreferredChannel = useCallback((preferredChannel: PaymentChannel) => {
    setPrefs((prev) =>
      saveDriverPreferences({
        ...prev,
        preferredChannel,
      }),
    );
  }, []);

  const updateSmsPreference = useCallback(
    (smsPhone: string, smsReminderDefault: boolean) => {
      setPrefs((prev) =>
        saveDriverPreferences({
          ...prev,
          smsPhone: smsPhone.trim().slice(0, 20),
          smsReminderDefault,
        }),
      );
    },
    [],
  );

  return {
    prefs,
    toggleFavorite,
    updateVehicle,
    updatePreferredChannel,
    updateSmsPreference,
  };
}
