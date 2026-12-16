import { useState } from 'react';
import { CarFront } from 'lucide-react';
import { Lang, VehicleCategory } from '@backend';
import { VEHICLE_MEDIA_MAP } from '../constants/vehicleMedia';

interface VehiclePhotoProps {
  vehicleType: VehicleCategory;
  lang: Lang;
  className?: string;
}

export function VehiclePhoto({
  vehicleType,
  lang,
  className = '',
}: VehiclePhotoProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const spec = VEHICLE_MEDIA_MAP[vehicleType];
  const alt = lang === 'fr' ? spec.altFr : spec.altEn;
  const label = lang === 'fr' ? spec.labelFr : spec.labelEn;
  const showFallback = failedSrc === spec.imageUrl;

  if (showFallback) {
    return (
      <div
        className={`bg-gradient-to-br from-zinc-200 to-zinc-300 flex flex-col items-center justify-center gap-1.5 text-zinc-700 ${className}`}
      >
        <CarFront className="w-6 h-6" />
        <span className="text-[11px] font-semibold">{label}</span>
      </div>
    );
  }

  return (
    <img
      src={spec.imageUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(spec.imageUrl)}
      className={`object-cover ${className}`}
    />
  );
}
