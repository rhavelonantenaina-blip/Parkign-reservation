export type GarageCategory =
  | 'campus'
  | 'garage'
  | 'airport'
  | 'hotel'
  | 'valet';

export type GarageStatus = 'active' | 'maintenance';

export interface ParkingGarage {
  id: string;
  name: string;
  city: string;
  address: string;
  category: GarageCategory;
  latitude: number;
  longitude: number;
  hourlyRate: number;
  totalSpots: number; // Always 30 per documented specification
  evChargers: boolean;
  covered: boolean;
  hours: string;
  descriptionFr: string;
  descriptionEn: string;
  status?: GarageStatus;
  createdByUid?: string;
}

export interface SaveGarageInput {
  id?: string;
  name: string;
  city: string;
  address: string;
  category: GarageCategory;
  latitude: number;
  longitude: number;
  hourlyRate: number;
  evChargers: boolean;
  covered: boolean;
  hours: string;
  descriptionFr: string;
  descriptionEn: string;
  status: GarageStatus;
}

export type StaffRole = 'superadmin' | 'admin' | 'agent_parking';
export type StaffStatus = 'active' | 'suspended';

export interface StaffAccount {
  id: string;
  email: string;
  authUid?: string;
  fullName: string;
  phone: string;
  role: StaffRole;
  assignedGarageId: string; // '' = all sites
  badgeCode: string;
  shiftLabel: string;
  status: StaffStatus;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SaveStaffInput {
  email: string;
  authUid?: string;
  initialPassword?: string;
  fullName: string;
  phone: string;
  role: StaffRole;
  assignedGarageId: string;
  badgeCode: string;
  shiftLabel: string;
  status: StaffStatus;
}

export const BOOTSTRAPPED_SUPERADMIN_EMAIL = 'rhavelonantenaina@gmail.com';
export const BOOTSTRAPPED_SUPERADMIN_EMAILS: readonly string[] = [
  'rhavelonantenaina@gmail.com',
  'belhardo@gmail.com',
  'belhardor@gmail.com',
];

export const PRE_REGISTERED_BACKOFFICE_ACCOUNTS: readonly SaveStaffInput[] = [
  {
    email: 'rhavelonantenaina@gmail.com',
    fullName: 'Direction SuperAdmin ParkGrid',
    phone: '034 00 001 01',
    role: 'superadmin',
    assignedGarageId: '',
    badgeCode: 'SA-001',
    shiftLabel: '08:00 – 18:00',
    status: 'active',
  },
  {
    email: 'belhardo@gmail.com',
    fullName: 'SuperAdmin Opérations',
    phone: '034 00 001 02',
    role: 'superadmin',
    assignedGarageId: '',
    badgeCode: 'SA-002',
    shiftLabel: '08:00 – 18:00',
    status: 'active',
  },
  {
    email: 'admin.tana@parkgrid.mg',
    fullName: 'Administrateur Réseau Tana',
    phone: '034 10 200 10',
    role: 'admin',
    assignedGarageId: '',
    badgeCode: 'ADM-001',
    shiftLabel: '08:00 – 18:00',
    status: 'active',
  },
];

export type AuditLogTargetType = 'staff' | 'garage' | 'reservation' | 'session';

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: StaffRole;
  action: string;
  targetType: AuditLogTargetType;
  targetId: string;
  details: string;
  createdAt?: unknown;
}

export interface SpotSelection {
  spotNumber: number; // 1..30
  startSlot: number; // 0..46
  endSlot: number; // 1..47
}

export type PaymentChannel = 'card' | 'mvola' | 'orange_money' | 'airtel_money';
export type VehicleCategory = 'citadine' | 'suv' | 'utilitaire' | 'moto';

export type SmsReminderStatus = 'disabled' | 'scheduled' | 'sent';

export interface SmsReminderConfig {
  enabled: boolean;
  phoneNumber: string;
  leadMinutes: number; // Always 15
  status: SmsReminderStatus;
  sentAtIso: string;
}

export interface DriverPreferences {
  favoriteGarageIds: string[];
  vehicleType: VehicleCategory;
  plateNumber: string;
  preferredChannel: PaymentChannel;
  smsPhone: string;
  smsReminderDefault: boolean;
}

export interface PaymentSummary {
  cardholderName: string;
  last4: string;
  expiry: string; // MMYY
  receiptEmail: string;
}

export interface PaymentFormInput {
  channel?: PaymentChannel;
  cardholderName: string;
  receiptEmail: string;
  cardNumber: string;
  expiry: string;
  cvv: string;
  mobilePhone?: string;
  smsReminderEnabled?: boolean;
  smsPhone?: string;
}

export type ReservationStatus = 'active' | 'cancelled' | 'completed';

export interface ReservationValidationMeta {
  uid: string;
  email: string;
  name: string;
  role: StaffRole;
}

export interface ReservationRecord {
  id: string;
  userId: string;
  confirmationCode: string;
  garageId: string;
  garageName: string;
  reservationDate: string; // YYYY-MM-DD
  spots: SpotSelection[]; // 1..3 items
  totalHours: number;
  totalAmount: number;
  paymentSummary: PaymentSummary;
  status: ReservationStatus;
  smsReminder?: SmsReminderConfig;
  validatedBy?: ReservationValidationMeta;
  isGuest?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdAtIso?: string;
}

export interface SpotLockRecord {
  lockId: string;
  reservationId: string;
  userId: string;
  garageId: string;
  reservationDate: string;
  spotNumber: number;
  startSlot: number;
  endSlot: number;
  status: 'reserved' | 'released';
}

export interface AuthNotice {
  tone: 'amber' | 'red';
  message: string;
  showNewTabHint?: boolean;
}

export interface AuthUserSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  tenantId: string | null;
}

export interface ClientUserProfile {
  uid: string;
  displayName: string;
  email: string;
  phoneNumber: string;
  createdAtIso: string;
  updatedAtIso: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type PriceRangePresetId = 'all' | 'eco' | 'mid' | 'premium';
export type GarageCategoryFilter = 'all' | 'favorites' | GarageCategory;
export type GarageSortPriority = 'recommended' | 'fastest' | 'cheapest';

export interface GarageFilterCriteria {
  category: GarageCategoryFilter;
  district?: string;
  sortPriority: GarageSortPriority;
  priceRange: PriceRangePresetId;
  maxHourlyRate: number;
  searchQuery: string;
  favoriteGarageIds: string[];
}

export type AppTab = 'map' | 'grid' | 'reservations';
export type Lang = 'fr' | 'en';
