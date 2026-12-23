import { useMemo, useState } from 'react';
import {
  BellRing,
  Check,
  Copy,
  MapPin,
  Navigation,
  Share2,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  formatAriary,
  GARAGES,
  getReservationExpirationTiming,
  Lang,
  ParkingGarage,
  ReservationRecord,
  slotToLabel,
  VehicleCategory,
} from '@backend';
import { VehiclePhoto } from './VehiclePhoto';

interface AccessPassModalProps {
  lang: Lang;
  garages?: ParkingGarage[];
  reservation: ReservationRecord;
  vehicleType: VehicleCategory;
  plateNumber: string;
  onStartNavigation?: (reservation: ReservationRecord) => void;
  onClose: () => void;
}

function buildQrMatrix(seedText: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false),
  );

  const drawFinder = (top: number, left: number) => {
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[top + r][left + c] = isBorder || isCenter;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= size - 8;
      const inBottomLeft = r >= size - 8 && c < 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;

      if (r === 6 || c === 6) {
        grid[r][c] = (r + c) % 2 === 0;
        continue;
      }

      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619) >>> 0;
      grid[r][c] = (hash & 1) === 1;
    }
  }

  return grid;
}

export function AccessPassModal({
  lang,
  garages = GARAGES,
  reservation,
  vehicleType,
  plateNumber,
  onStartNavigation,
  onClose,
}: AccessPassModalProps) {
  const isFr = lang === 'fr';
  const [copied, setCopied] = useState(false);
  const [sharedFeedback, setSharedFeedback] = useState(false);

  const garage = useMemo(
    () => garages.find((g) => g.id === reservation.garageId) || garages[0] || GARAGES[0],
    [garages, reservation.garageId],
  );

  const matrix = useMemo(
    () =>
      buildQrMatrix(
        `${reservation.confirmationCode}|${reservation.garageId}|${reservation.reservationDate}`,
      ),
    [reservation.confirmationCode, reservation.garageId, reservation.reservationDate],
  );

  const safeSpots = Array.isArray(reservation.spots) ? reservation.spots : [];
  const minStart = safeSpots.length
    ? Math.min(...safeSpots.map((s) => s.startSlot))
    : 0;
  const maxEnd = safeSpots.length
    ? Math.max(...safeSpots.map((s) => s.endSlot))
    : 1;

  const directionsHref = `https://www.google.com/maps/dir/?api=1&destination=${garage.latitude},${garage.longitude}&travelmode=driving`;
  const isCancelled = reservation.status === 'cancelled';
  const isCompleted = reservation.status === 'completed';
  const isActive = reservation.status === 'active';
  const smsTiming = useMemo(
    () =>
      getReservationExpirationTiming(
        reservation.reservationDate,
        safeSpots,
        15,
        Date.now(),
        isFr,
      ),
    [reservation.reservationDate, safeSpots, isFr],
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(reservation.confirmationCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleShare = async () => {
    const shareText = isFr
      ? `Pass ParkGrid ${reservation.confirmationCode} — ${reservation.garageName} le ${reservation.reservationDate} (${slotToLabel(minStart, true)}–${slotToLabel(maxEnd, true)})`
      : `ParkGrid Pass ${reservation.confirmationCode} — ${reservation.garageName} on ${reservation.reservationDate} (${slotToLabel(minStart, false)}–${slotToLabel(maxEnd, false)})`;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `ParkGrid · ${reservation.confirmationCode}`,
          text: shareText,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareText);
      setSharedFeedback(true);
      setTimeout(() => setSharedFeedback(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1200] bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-zinc-200 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl max-h-[92vh] overflow-y-auto text-zinc-900">
        <div className="w-10 h-1.5 bg-zinc-300 rounded-full mx-auto sm:hidden" />

        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>
                {isCancelled
                  ? isFr
                    ? 'Pass annulé'
                    : 'Cancelled pass'
                  : isCompleted
                    ? isFr
                      ? 'Pass clôturé'
                      : 'Completed pass'
                    : isFr
                      ? 'Pass d’accès barrière'
                      : 'Gate entry pass'}
              </span>
            </div>
            <h2 className="font-display text-xl font-bold text-zinc-900 mt-1">
              {reservation.garageName}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isFr ? 'Fermer' : 'Close'}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-[#f6f6f4] border border-zinc-200/80 rounded-2xl p-5 flex flex-col items-center gap-3 text-center">
          <div className="bg-white p-3.5 rounded-2xl border border-zinc-200 shadow-xs">
            <svg
              viewBox="0 0 21 21"
              className="w-40 h-40"
              shapeRendering="crispEdges"
              aria-label={`QR ${reservation.confirmationCode}`}
            >
              <rect width="21" height="21" fill="#ffffff" />
              {matrix.map((row, r) =>
                row.map((filled, c) =>
                  filled ? (
                    <rect
                      key={`${r}-${c}`}
                      x={c}
                      y={r}
                      width={1}
                      height={1}
                      fill={isCancelled ? '#991b1b' : '#18181b'}
                    />
                  ) : null,
                ),
              )}
            </svg>
          </div>

          <div className="font-mono tabular-nums text-lg font-bold tracking-wider text-zinc-900">
            {reservation.confirmationCode}
          </div>
          <div className="text-xs text-zinc-600 flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>{garage.address}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs bg-[#f6f6f4] border border-zinc-200/80 rounded-2xl p-4">
          <div>
            <div className="text-zinc-500">Date</div>
            <div className="font-mono tabular-nums font-semibold text-zinc-900 mt-0.5">
              {reservation.reservationDate}
            </div>
          </div>
          <div>
            <div className="text-zinc-500">{isFr ? 'Créneau' : 'Window'}</div>
            <div className="font-mono tabular-nums font-semibold text-zinc-900 mt-0.5">
              {slotToLabel(minStart, isFr)} – {slotToLabel(maxEnd, isFr)}
            </div>
          </div>
          <div>
            <div className="text-zinc-500">{isFr ? 'Places' : 'Spots'}</div>
            <div className="font-mono tabular-nums font-semibold text-zinc-900 mt-0.5">
              {safeSpots
                .map((s) => `#${String(s.spotNumber).padStart(2, '0')}`)
                .join(', ')}
            </div>
          </div>
          <div>
            <div className="text-zinc-500">{isFr ? 'Montant payé' : 'Paid'}</div>
            <div className="font-mono tabular-nums font-semibold text-emerald-700 mt-0.5">
              {formatAriary(reservation.totalAmount)}
            </div>
          </div>
          {(plateNumber || vehicleType) && (
            <div className="col-span-2 pt-2.5 border-t border-zinc-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <VehiclePhoto
                  vehicleType={vehicleType}
                  lang={lang}
                  className="w-12 h-9 rounded-lg shrink-0 border border-zinc-200"
                />
                <div className="min-w-0">
                  <div className="text-[11px] text-zinc-500">
                    {isFr ? 'Véhicule enregistré' : 'Registered vehicle'}
                  </div>
                  <div className="font-mono font-semibold text-zinc-900 uppercase truncate">
                    {vehicleType}
                    {plateNumber ? ` · ${plateNumber}` : ''}
                  </div>
                </div>
              </div>
            </div>
          )}
          {reservation.smsReminder?.enabled && isActive && (
            <div className="col-span-2 pt-2.5 border-t border-zinc-200 flex items-center justify-between gap-2 text-[11px] text-emerald-800">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <BellRing className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                {reservation.smsReminder.status === 'sent'
                  ? isFr
                    ? 'Alerte SMS T-15 min envoyée'
                    : 'T-15 min SMS sent'
                  : isFr
                    ? `SMS T-15 min prévu à ${smsTiming.reminderTimeLabel}`
                    : `T-15 min SMS at ${smsTiming.reminderTimeLabel}`}
              </span>
              <span className="font-mono font-semibold text-zinc-900">
                {reservation.smsReminder.phoneNumber}
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-full transition-colors"
          >
            {copied ? (
              <Check className="w-4 h-4 text-emerald-600" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
            <span>
              {copied
                ? isFr
                  ? 'Copié'
                  : 'Copied'
                : isFr
                  ? 'Copier code'
                  : 'Copy code'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleShare()}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-full transition-colors"
          >
            <Share2 className="w-4 h-4" />
            <span>
              {sharedFeedback
                ? isFr
                  ? 'Lien copié'
                  : 'Copied'
                : isFr
                  ? 'Partager'
                  : 'Share'}
            </span>
          </button>
        </div>

        {onStartNavigation && isActive ? (
          <button
            type="button"
            onClick={() => {
              onClose();
              onStartNavigation(reservation);
            }}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors"
          >
            <Navigation className="w-4 h-4 text-lime-300" />
            <span>
              {isFr
                ? 'Suivre l’itinéraire en direct (GPS)'
                : 'Start live turn-by-turn route'}
            </span>
          </button>
        ) : (
          <a
            href={directionsHref}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors"
          >
            <Navigation className="w-4 h-4" />
            <span>
              {isFr
                ? 'Ouvrir l’itinéraire GPS (Antananarivo)'
                : 'Open GPS directions'}
            </span>
          </a>
        )}
      </div>
    </div>
  );
}
