import { jsPDF } from 'jspdf';
import { formatAriary } from '../domain/pricing';
import { slotToLabel } from '../domain/scheduling';
import { Lang, ReservationRecord } from '../domain/types';

export interface OfficialReceiptPdfInput {
  lang: Lang;
  customerName: string;
  customerEmail: string;
  reservations: ReservationRecord[];
  generatedAtIso?: string;
}

export interface GeneratedPdfPayload {
  filename: string;
  arrayBuffer: ArrayBuffer;
  documentRef: string;
}

function toPdfSafeText(value: string): string {
  return String(value ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\xFF]/g, ' ');
}

function computeDocumentRef(reservations: ReservationRecord[], iso: string): string {
  const seed = `${iso}|${reservations.map((r) => r.confirmationCode).join('|')}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `PG-REC-${hash.toString(36).toUpperCase().padStart(6, '0')}`;
}

export function buildOfficialReceiptsPdf(
  input: OfficialReceiptPdfInput,
): GeneratedPdfPayload {
  const isFr = input.lang === 'fr';
  const generatedIso = input.generatedAtIso || new Date().toISOString();
  const generatedDate = new Date(generatedIso);
  const generatedLabel = Number.isNaN(generatedDate.getTime())
    ? generatedIso.slice(0, 16)
    : generatedDate.toLocaleString(isFr ? 'fr-FR' : 'en-US', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });

  const documentRef = computeDocumentRef(input.reservations, generatedIso);
  const singleMode = input.reservations.length === 1;
  const filename = singleMode
    ? `ParkGrid-Recu-${input.reservations[0].confirmationCode}.pdf`
    : `ParkGrid-Recapitulatif-Recus-${generatedIso.slice(0, 10)}.pdf`;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  const drawHeader = (isContinuation = false) => {
    doc.setFillColor(9, 9, 11);
    doc.rect(0, 0, pageWidth, isContinuation ? 20 : 34, 'F');

    doc.setFillColor(190, 242, 100);
    doc.rect(marginX, isContinuation ? 5 : 8, 3, isContinuation ? 10 : 18, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isContinuation ? 12 : 16);
    doc.text('ParkGrid', marginX + 7, isContinuation ? 11.5 : 15);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isContinuation ? 8 : 9);
    doc.setTextColor(212, 212, 216);
    doc.text(
      toPdfSafeText(
        singleMode
          ? isFr
            ? 'RECU ELECTRONIQUE OFFICIEL DE STATIONNEMENT'
            : 'OFFICIAL PARKING E-RECEIPT'
          : isFr
            ? 'RECAPITULATIF OFFICIEL DES E-RECUS CLIENT'
            : 'OFFICIAL CLIENT E-RECEIPTS SUMMARY',
      ),
      marginX + 7,
      isContinuation ? 16 : 21,
    );

    if (!isContinuation) {
      doc.setFontSize(8);
      doc.setTextColor(161, 161, 170);
      doc.text(
        toPdfSafeText('Antananarivo, Madagascar · Tarifs en Ariary (MGA)'),
        marginX + 7,
        26,
      );

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text(toPdfSafeText(`Ref: ${documentRef}`), pageWidth - marginX, 15, {
        align: 'right',
      });
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(212, 212, 216);
      doc.text(
        toPdfSafeText(
          `${isFr ? 'Emis le' : 'Issued'} ${generatedLabel}`,
        ),
        pageWidth - marginX,
        21,
        { align: 'right' },
      );
    }
  };

  drawHeader(false);

  let y = 42;

  const activeCount = input.reservations.filter((r) => r.status === 'active').length;
  const completedCount = input.reservations.filter((r) => r.status === 'completed').length;
  const cancelledCount = input.reservations.filter((r) => r.status === 'cancelled').length;
  const billableTotal = input.reservations
    .filter((r) => r.status !== 'cancelled')
    .reduce((sum, r) => sum + r.totalAmount, 0);
  const totalHoursSum = input.reservations
    .filter((r) => r.status !== 'cancelled')
    .reduce((sum, r) => sum + r.totalHours, 0);

  // Client & Summary Card
  doc.setFillColor(246, 246, 244);
  doc.setDrawColor(228, 228, 231);
  doc.roundedRect(marginX, y, contentWidth, 28, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(113, 113, 122);
  doc.text(isFr ? 'TITULAIRE / CLIENT' : 'ACCOUNT HOLDER', marginX + 5, y + 7);
  doc.text(
    isFr ? 'RESERVATIONS INCLUSES' : 'INCLUDED BOOKINGS',
    marginX + 82,
    y + 7,
  );
  doc.text(
    isFr ? 'TOTAL VALIDE (MGA)' : 'VALID TOTAL (MGA)',
    pageWidth - marginX - 5,
    y + 7,
    { align: 'right' },
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(24, 24, 27);
  doc.text(
    toPdfSafeText(input.customerName || (isFr ? 'Client ParkGrid' : 'ParkGrid Driver')).slice(
      0,
      36,
    ),
    marginX + 5,
    y + 14,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(82, 82, 91);
  doc.text(
    toPdfSafeText(input.customerEmail || '-').slice(0, 42),
    marginX + 5,
    y + 20,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(24, 24, 27);
  doc.text(
    toPdfSafeText(
      `${input.reservations.length} (${activeCount} ${isFr ? 'act.' : 'act.'} / ${completedCount} ${isFr ? 'term.' : 'done'} / ${cancelledCount} ${isFr ? 'ann.' : 'canc.'})`,
    ),
    marginX + 82,
    y + 14,
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(82, 82, 91);
  doc.text(
    toPdfSafeText(
      isFr
        ? `Duree valide cumulee : ${totalHoursSum} h`
        : `Total valid duration: ${totalHoursSum} h`,
    ),
    marginX + 82,
    y + 20,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(5, 150, 105);
  doc.text(
    toPdfSafeText(formatAriary(billableTotal)),
    pageWidth - marginX - 5,
    y + 15,
    { align: 'right' },
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(82, 82, 91);
  doc.text(
    toPdfSafeText(isFr ? 'Inclut frais de service 8 %' : 'Includes 8% service fee'),
    pageWidth - marginX - 5,
    y + 21,
    { align: 'right' },
  );

  y += 35;

  // Section Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(24, 24, 27);
  doc.text(
    toPdfSafeText(
      isFr
        ? 'Detail officiel des transactions et places reservees'
        : 'Official breakdown of transactions & reserved bays',
    ),
    marginX,
    y,
  );
  y += 5;

  const drawRowCard = (res: ReservationRecord) => {
    const safeSpots = Array.isArray(res.spots) ? res.spots : [];
    const spotsText = safeSpots
      .map(
        (s) =>
          `#${String(s.spotNumber).padStart(2, '0')} (${slotToLabel(s.startSlot, isFr)}-${slotToLabel(s.endSlot, isFr)})`,
      )
      .join(', ');
    const wrappedSpots = doc.splitTextToSize(
      toPdfSafeText(`${isFr ? 'Places' : 'Spots'}: ${spotsText || '-'}`),
      contentWidth - 52,
    ) as string[];
    const cardHeight = Math.max(27, 20 + wrappedSpots.length * 4.5);

    if (y + cardHeight > pageHeight - 24) {
      doc.addPage();
      drawHeader(true);
      y = 28;
    }

    const isCancelled = res.status === 'cancelled';
    const isCompleted = res.status === 'completed';

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.roundedRect(marginX, y, contentWidth, cardHeight, 2, 2, 'FD');

    // Left Status Bar
    if (isCancelled) {
      doc.setFillColor(220, 38, 38);
    } else if (isCompleted) {
      doc.setFillColor(113, 113, 122);
    } else {
      doc.setFillColor(5, 150, 105);
    }
    doc.rect(marginX, y, 2.2, cardHeight, 'F');

    // Row 1: Confirmation Code + Date + Status + Amount
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(24, 24, 27);
    doc.text(toPdfSafeText(res.confirmationCode || 'PRK'), marginX + 6, y + 6.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(113, 113, 122);
    doc.text(
      toPdfSafeText(`|  ${res.reservationDate || '-'}  |  ${res.totalHours || 0}h`),
      marginX + 34,
      y + 6.5,
    );

    const statusText = isCancelled
      ? isFr
        ? 'ANNULEE'
        : 'CANCELLED'
      : isCompleted
        ? isFr
          ? 'CLOTUREE'
          : 'COMPLETED'
        : isFr
          ? 'ACTIVE'
          : 'ACTIVE';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    if (isCancelled) {
      doc.setTextColor(185, 28, 28);
    } else if (isCompleted) {
      doc.setTextColor(82, 82, 91);
    } else {
      doc.setTextColor(5, 150, 105);
    }
    doc.text(statusText, pageWidth - marginX - 42, y + 6.5, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(isCancelled ? 161 : 24, isCancelled ? 161 : 24, isCancelled ? 170 : 27);
    doc.text(
      toPdfSafeText(formatAriary(res.totalAmount || 0)),
      pageWidth - marginX - 5,
      y + 6.5,
      { align: 'right' },
    );

    // Row 2: Garage Name & Payment Summary
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(39, 39, 42);
    doc.text(
      toPdfSafeText(res.garageName || 'Parking ParkGrid').slice(0, 56),
      marginX + 6,
      y + 13,
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(113, 113, 122);
    const holderName = res.paymentSummary?.cardholderName || 'Client ParkGrid';
    const last4 = res.paymentSummary?.last4 || '0000';
    doc.text(
      toPdfSafeText(`${holderName} · **** ${last4}`).slice(0, 38),
      pageWidth - marginX - 5,
      y + 13,
      { align: 'right' },
    );

    // Row 3: Spots & Windows
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(82, 82, 91);
    doc.text(wrappedSpots, marginX + 6, y + 19);

    y += cardHeight + 3.5;
  };

  for (const res of input.reservations) {
    drawRowCard(res);
  }

  // Page Footers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(228, 228, 231);
    doc.line(marginX, pageHeight - 15, pageWidth - marginX, pageHeight - 15);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(113, 113, 122);
    doc.text(
      toPdfSafeText(
        isFr
          ? `Document officiel ParkGrid (${documentRef}) - Pass QR requis a la barriere - Annulation gratuite jusqu'a T-1h`
          : `Official ParkGrid receipt (${documentRef}) - QR Pass required at gate - Free cancellation up to T-1h`,
      ),
      marginX,
      pageHeight - 9.5,
    );
    doc.text(
      `${p} / ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 9.5,
      { align: 'right' },
    );
  }

  const arrayBuffer = doc.output('arraybuffer');
  return {
    filename,
    arrayBuffer,
    documentRef,
  };
}

export function downloadOfficialReceiptsPdf(
  input: OfficialReceiptPdfInput,
): GeneratedPdfPayload {
  const payload = buildOfficialReceiptsPdf(input);
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const blob = new Blob([payload.arrayBuffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = payload.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
  return payload;
}
