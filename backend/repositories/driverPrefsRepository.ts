import { DriverPreferences } from '../domain/types';

const DRIVER_PREFS_KEY = 'parkgrid_driver_prefs_v1';

const DEFAULT_PREFS: DriverPreferences = {
  favoriteGarageIds: ['analakely_independance'],
  vehicleType: 'citadine',
  plateNumber: '',
  preferredChannel: 'mvola',
  smsPhone: '',
  smsReminderDefault: true,
};

export function loadDriverPreferences(): DriverPreferences {
  try {
    const raw = localStorage.getItem(DRIVER_PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<DriverPreferences>;
    return {
      favoriteGarageIds: Array.isArray(parsed.favoriteGarageIds)
        ? parsed.favoriteGarageIds.filter((id): id is string => typeof id === 'string')
        : DEFAULT_PREFS.favoriteGarageIds,
      vehicleType:
        parsed.vehicleType === 'citadine' ||
        parsed.vehicleType === 'suv' ||
        parsed.vehicleType === 'utilitaire' ||
        parsed.vehicleType === 'moto'
          ? parsed.vehicleType
          : DEFAULT_PREFS.vehicleType,
      plateNumber:
        typeof parsed.plateNumber === 'string'
          ? parsed.plateNumber.slice(0, 16)
          : '',
      preferredChannel:
        parsed.preferredChannel === 'card' ||
        parsed.preferredChannel === 'mvola' ||
        parsed.preferredChannel === 'orange_money' ||
        parsed.preferredChannel === 'airtel_money'
          ? parsed.preferredChannel
          : DEFAULT_PREFS.preferredChannel,
      smsPhone:
        typeof parsed.smsPhone === 'string'
          ? parsed.smsPhone.slice(0, 20)
          : '',
      smsReminderDefault:
        typeof parsed.smsReminderDefault === 'boolean'
          ? parsed.smsReminderDefault
          : DEFAULT_PREFS.smsReminderDefault,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveDriverPreferences(prefs: DriverPreferences): DriverPreferences {
  try {
    localStorage.setItem(DRIVER_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota restrictions
  }
  return prefs;
}

export function toggleFavoriteGarage(
  current: DriverPreferences,
  garageId: string,
): DriverPreferences {
  const exists = current.favoriteGarageIds.includes(garageId);
  const nextFavorites = exists
    ? current.favoriteGarageIds.filter((id) => id !== garageId)
    : [...current.favoriteGarageIds, garageId];

  return saveDriverPreferences({
    ...current,
    favoriteGarageIds: nextFavorites,
  });
}
