import { SERVICE_FEE_RATE } from './garagesCatalog';
import { SpotSelection } from './types';

export function formatAriary(amount: number): string {
  const rounded = Math.round(amount);
  const formatted = rounded
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${formatted} Ar`;
}

export function computeCartTotals(
  spots: SpotSelection[],
  hourlyRate: number,
): { totalHours: number; subtotal: number; serviceFee: number; totalAmount: number } {
  const totalHalfHours = spots.reduce(
    (acc, spot) => acc + Math.max(0, spot.endSlot - spot.startSlot),
    0,
  );
  const totalHours = totalHalfHours / 2;
  const subtotal = Math.round(totalHours * hourlyRate);
  const serviceFee = Math.round(subtotal * SERVICE_FEE_RATE);
  const totalAmount = subtotal + serviceFee;

  return { totalHours, subtotal, serviceFee, totalAmount };
}
