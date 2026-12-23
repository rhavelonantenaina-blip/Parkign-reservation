import { auth } from '../firebase/client';
import { Lang, ReservationRecord } from '../domain/types';

export interface SendReceiptsEmailParams {
  recipientEmail: string;
  customerName: string;
  reservations: ReservationRecord[];
  lang: Lang;
}

export interface SendReceiptsEmailResult {
  ok: true;
  provider: 'resend' | 'webhook' | 'in_app_dispatch';
  recipientEmail: string;
  filename: string;
  documentRef: string;
  sentAtIso: string;
}

export async function sendOfficialReceiptsByEmail(
  params: SendReceiptsEmailParams,
): Promise<SendReceiptsEmailResult> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.isAnonymous) {
    throw new Error(
      params.lang === 'fr'
        ? 'Veuillez vous connecter à votre compte pour envoyer le récapitulatif PDF par e-mail.'
        : 'Please sign in to send the official PDF summary by email.',
    );
  }

  const idToken = await currentUser.getIdToken();

  const response = await fetch('/api/receipts/send-email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      recipientEmail: params.recipientEmail.trim().toLowerCase(),
      customerName: params.customerName.trim(),
      lang: params.lang,
      reservations: params.reservations.map((r) => ({
        id: r.id,
        confirmationCode: r.confirmationCode,
        garageId: r.garageId,
        garageName: r.garageName,
        reservationDate: r.reservationDate,
        spots: r.spots,
        totalHours: r.totalHours,
        totalAmount: r.totalAmount,
        status: r.status,
        paymentSummary: r.paymentSummary,
      })),
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | (Partial<SendReceiptsEmailResult> & { error?: string })
    | null;

  if (!response.ok || !payload?.ok || !payload.filename || !payload.documentRef) {
    throw new Error(
      payload?.error ||
        (params.lang === 'fr'
          ? 'Impossible d’envoyer le récapitulatif PDF par e-mail.'
          : 'Unable to send the PDF summary by email.'),
    );
  }

  return {
    ok: true,
    provider: payload.provider || 'in_app_dispatch',
    recipientEmail: payload.recipientEmail || params.recipientEmail,
    filename: payload.filename,
    documentRef: payload.documentRef,
    sentAtIso: payload.sentAtIso || new Date().toISOString(),
  };
}
