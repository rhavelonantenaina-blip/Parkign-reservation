import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { GARAGES, TOTAL_SPOTS_PER_GARAGE } from '../domain/garagesCatalog';
import {
  AuthUserSummary,
  GarageCategory,
  GarageStatus,
  ParkingGarage,
  SaveGarageInput,
} from '../domain/types';
import {
  db,
  handleFirestoreError,
  OperationType,
  reportFirestoreError,
} from '../firebase/client';

const VALID_CATEGORIES: GarageCategory[] = [
  'campus',
  'garage',
  'airport',
  'hotel',
  'valet',
];

export function buildGarageSlug(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 44);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || 'parking'}_${suffix}`;
}

export function subscribeCloudGarages(
  onData: (garages: ParkingGarage[]) => void,
): Unsubscribe {
  const path = 'garages';
  const q = query(
    collection(db, path),
    where('status', 'in', ['active', 'maintenance']),
    limit(50),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const rows: ParkingGarage[] = snapshot.docs.map((d) => {
        const data = d.data();
        const rawCategory = String(data.category) as GarageCategory;
        return {
          id: String(data.id || d.id),
          name: String(data.name || ''),
          city: String(data.city || 'Antananarivo 101'),
          address: String(data.address || ''),
          category: VALID_CATEGORIES.includes(rawCategory)
            ? rawCategory
            : 'garage',
          latitude: Number(data.latitude ?? -18.91),
          longitude: Number(data.longitude ?? 47.52),
          hourlyRate: Number(data.hourlyRate ?? 3000),
          totalSpots: TOTAL_SPOTS_PER_GARAGE,
          evChargers: Boolean(data.evChargers),
          covered: Boolean(data.covered),
          hours: String(data.hours || '06:00 – 22:00'),
          descriptionFr: String(data.descriptionFr || ''),
          descriptionEn: String(data.descriptionEn || ''),
          status: (data.status === 'maintenance'
            ? 'maintenance'
            : 'active') as GarageStatus,
          createdByUid: data.createdByUid
            ? String(data.createdByUid)
            : undefined,
        };
      });
      onData(rows);
    },
    (error) => {
      reportFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function saveGarageRecord(params: {
  actor: AuthUserSummary;
  input: SaveGarageInput;
  isExistingCloudDoc: boolean;
}): Promise<ParkingGarage> {
  const { actor, input, isExistingCloudDoc } = params;
  const cleanName = input.name.trim().slice(0, 100);
  const cleanCity = input.city.trim().slice(0, 60);
  const cleanAddress = input.address.trim().slice(0, 160);
  const cleanHours = input.hours.trim().slice(0, 40);
  const cleanDescFr = input.descriptionFr.trim().slice(0, 300);
  const cleanDescEn = (input.descriptionEn.trim() || cleanDescFr).slice(0, 300);

  if (cleanName.length < 2) {
    throw new Error('Le nom du parking doit contenir au moins 2 caractères.');
  }
  if (cleanCity.length < 2) {
    throw new Error('La ville ou zone doit contenir au moins 2 caractères.');
  }
  if (cleanAddress.length < 4) {
    throw new Error('L’adresse complète est requise (min. 4 caractères).');
  }
  if (cleanDescFr.length < 4) {
    throw new Error('La description doit contenir au moins 4 caractères.');
  }

  const hourlyRate = Math.round(Number(input.hourlyRate));
  if (!Number.isFinite(hourlyRate) || hourlyRate < 500 || hourlyRate > 50000) {
    throw new Error('Le tarif horaire doit être compris entre 500 et 50 000 Ar.');
  }

  const latitude = Number(input.latitude);
  const longitude = Number(input.longitude);
  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error('Coordonnées GPS invalides.');
  }

  const garageId =
    input.id && /^[a-zA-Z0-9_\-]+$/.test(input.id)
      ? input.id.slice(0, 64)
      : buildGarageSlug(cleanName);

  const ref = doc(db, 'garages', garageId);

  if (isExistingCloudDoc) {
    try {
      await updateDoc(ref, {
        name: cleanName,
        city: cleanCity,
        address: cleanAddress,
        category: input.category,
        latitude,
        longitude,
        hourlyRate,
        evChargers: Boolean(input.evChargers),
        covered: Boolean(input.covered),
        hours: cleanHours || '06:00 – 22:00',
        descriptionFr: cleanDescFr,
        descriptionEn: cleanDescEn,
        status: input.status,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `garages/${garageId}`);
    }
  } else {
    try {
      await setDoc(ref, {
        id: garageId,
        name: cleanName,
        city: cleanCity,
        address: cleanAddress,
        category: input.category,
        latitude,
        longitude,
        hourlyRate,
        totalSpots: TOTAL_SPOTS_PER_GARAGE,
        evChargers: Boolean(input.evChargers),
        covered: Boolean(input.covered),
        hours: cleanHours || '06:00 – 22:00',
        descriptionFr: cleanDescFr,
        descriptionEn: cleanDescEn,
        status: input.status,
        createdByUid: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `garages/${garageId}`);
    }
  }

  return {
    id: garageId,
    name: cleanName,
    city: cleanCity,
    address: cleanAddress,
    category: input.category,
    latitude,
    longitude,
    hourlyRate,
    totalSpots: TOTAL_SPOTS_PER_GARAGE,
    evChargers: Boolean(input.evChargers),
    covered: Boolean(input.covered),
    hours: cleanHours || '06:00 – 22:00',
    descriptionFr: cleanDescFr,
    descriptionEn: cleanDescEn,
    status: input.status,
    createdByUid: actor.uid,
  };
}

export async function seedBaselineGaragesToCloud(
  actor: AuthUserSummary,
  existingCloudIds: string[],
): Promise<number> {
  const missing = GARAGES.filter((g) => !existingCloudIds.includes(g.id));
  if (missing.length === 0) return 0;

  const batch = writeBatch(db);
  for (const g of missing) {
    const ref = doc(db, 'garages', g.id);
    batch.set(ref, {
      id: g.id,
      name: g.name,
      city: g.city,
      address: g.address,
      category: g.category,
      latitude: g.latitude,
      longitude: g.longitude,
      hourlyRate: g.hourlyRate,
      totalSpots: TOTAL_SPOTS_PER_GARAGE,
      evChargers: g.evChargers,
      covered: g.covered,
      hours: g.hours,
      descriptionFr: g.descriptionFr,
      descriptionEn: g.descriptionEn,
      status: 'active',
      createdByUid: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'garages');
  }
  return missing.length;
}

export async function updateGarageAvailabilityStatus(params: {
  actor: AuthUserSummary;
  garage: ParkingGarage;
  nextStatus: GarageStatus;
  isExistingCloudDoc: boolean;
}): Promise<void> {
  const { actor, garage, nextStatus, isExistingCloudDoc } = params;
  const ref = doc(db, 'garages', garage.id);

  if (isExistingCloudDoc) {
    try {
      await updateDoc(ref, {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `garages/${garage.id}`);
    }
    return;
  }

  try {
    await setDoc(ref, {
      id: garage.id,
      name: garage.name.trim().slice(0, 100),
      city: garage.city.trim().slice(0, 60),
      address: garage.address.trim().slice(0, 160),
      category: garage.category,
      latitude: Number(garage.latitude),
      longitude: Number(garage.longitude),
      hourlyRate: Math.round(Number(garage.hourlyRate)),
      totalSpots: TOTAL_SPOTS_PER_GARAGE,
      evChargers: Boolean(garage.evChargers),
      covered: Boolean(garage.covered),
      hours: garage.hours.trim().slice(0, 40) || '06:00 – 22:00',
      descriptionFr: garage.descriptionFr.trim().slice(0, 300),
      descriptionEn: (garage.descriptionEn || garage.descriptionFr).trim().slice(0, 300),
      status: nextStatus,
      createdByUid: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `garages/${garage.id}`);
  }
}

export async function deleteCloudGarage(garageId: string): Promise<void> {
  const path = `garages/${garageId}`;
  try {
    await deleteDoc(doc(db, 'garages', garageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
