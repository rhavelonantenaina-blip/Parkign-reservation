export * from './domain/types';
export * from './domain/garagesCatalog';
export * from './domain/pricing';
export * from './domain/scheduling';
export * from './domain/occupancyAnalytics';
export * from './domain/validation';
export {
  buildLockId,
  subscribeGarageSpotLocks,
} from './repositories/spotLockRepository';
export {
  compareReservationsDesc,
  subscribeUserReservations,
  subscribeAllReservations,
  updateBackofficeReservationStatus,
  updateCloudReservationSmsReminder,
} from './repositories/reservationRepository';
export {
  subscribeCloudGarages,
  saveGarageRecord,
  updateGarageAvailabilityStatus,
  seedBaselineGaragesToCloud,
  deleteCloudGarage,
} from './repositories/garageRepository';
export {
  buildStaffEmailKey,
  resolveUserStaffIdentity,
  subscribeStaffAccounts,
  saveStaffAccount,
  seedPreRegisteredStaffAccounts,
  deleteStaffAccount,
  getBackofficeInitInfo,
  isBackofficeInitialized,
  bootstrapBackofficeAccounts,
  type BackofficeInitInfo,
  type BootstrapAdditionalStaffInput,
  type BootstrapBackofficeInput,
  type ResolvedStaffIdentity,
} from './repositories/staffRepository';
export {
  recordBackofficeAudit,
  subscribeAuditLogs,
} from './repositories/auditLogRepository';
export {
  loadGuestReservations,
  updateGuestReservationSmsReminder,
} from './repositories/guestStorageRepository';
export {
  loadDriverPreferences,
  saveDriverPreferences,
  toggleFavoriteGarage,
} from './repositories/driverPrefsRepository';
export {
  fetchUserPhoneNumber,
  subscribeClientProfiles,
} from './repositories/userRepository';
export {
  subscribeAuthState,
  consumeGoogleRedirectResult,
  signInWithGoogleAccount,
  registerWithEmailAccount,
  signInWithEmailAccount,
  provisionStaffAuthAccount,
  validateBackofficePassword,
  generateStrongBackofficePassword,
  sendAccountPasswordReset,
  sendCurrentUserEmailVerification,
  reloadCurrentAuthUser,
  signOutAccount,
} from './services/authService';
export {
  submitReservationCheckout,
  extendReservationWithPolicy,
  cancelReservationWithPolicy,
  updateReservationSmsReminder,
  dispatchAndMarkSmsReminder,
  type SmsDispatchOutcome,
} from './services/bookingService';
export {
  fetchAntananarivoWeather,
  type WeatherTelemetry,
  type RoadConditionLevel,
} from './services/weatherService';
export {
  askBackofficeGeminiAssistant,
  type BackofficeAiTopic,
  type BackofficeAiTurn,
  type BackofficeAiMetricsContext,
  type AskBackofficeGeminiParams,
  type AskBackofficeGeminiResult,
} from './services/backofficeAiService';
export {
  buildOfficialReceiptsPdf,
  downloadOfficialReceiptsPdf,
  type OfficialReceiptPdfInput,
  type GeneratedPdfPayload,
} from './services/receiptPdfService';
export {
  sendOfficialReceiptsByEmail,
  type SendReceiptsEmailParams,
  type SendReceiptsEmailResult,
} from './services/receiptEmailService';


