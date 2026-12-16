import { Lang, PaymentFormInput, PaymentSummary } from './types';

export type PaymentValidationResult =
  | { valid: true; summary: PaymentSummary }
  | { valid: false; error: string };

const SMS_PHONE_REGEX = /^((03[23478]\d{7})|(\+[1-9]\d{7,14}))$/;

export function normalizeSmsPhone(raw: string): string {
  return raw.trim().replace(/[\s\-().]/g, '').slice(0, 20);
}

export function validateSmsPhone(
  raw: string,
  lang: Lang,
): { valid: true; phone: string } | { valid: false; error: string } {
  const normalized = normalizeSmsPhone(raw);
  if (!SMS_PHONE_REGEX.test(normalized)) {
    return {
      valid: false,
      error:
        lang === 'fr'
          ? 'Numéro SMS invalide pour le rappel T-15 min (ex : 034 12 345 67 ou +261341234567).'
          : 'Invalid SMS phone number for T-15 min alert (e.g. 034 12 345 67 or +261341234567).',
    };
  }
  return { valid: true, phone: normalized };
}

export function validatePaymentInput(
  input: PaymentFormInput,
  lang: Lang,
): PaymentValidationResult {
  const channel = input.channel ?? 'card';
  const cleanName = input.cardholderName.trim();
  const cleanEmail = input.receiptEmail.trim().toLowerCase();

  if (cleanName.length < 3 || /^\d+$/.test(cleanName)) {
    return {
      valid: false,
      error:
        lang === 'fr'
          ? 'Veuillez saisir un nom complet valide (minimum 3 caractères).'
          : 'Please enter a valid full name (at least 3 characters).',
    };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      valid: false,
      error:
        lang === 'fr'
          ? 'Veuillez saisir une adresse e-mail valide pour le reçu.'
          : 'Please enter a valid email address for your e-receipt.',
    };
  }

  if (input.smsReminderEnabled) {
    const rawSms = input.smsPhone?.trim() || (channel !== 'card' ? input.mobilePhone || '' : '');
    const smsCheck = validateSmsPhone(rawSms, lang);
    if (!smsCheck.valid) {
      return {
        valid: false,
        error: smsCheck.error,
      };
    }
  }

  if (channel !== 'card') {
    const digitsPhone = (input.mobilePhone || '').replace(/\D/g, '');
    const digitsPin = input.cvv.replace(/\D/g, '');

    if (!/^03[23478]\d{7}$/.test(digitsPhone)) {
      return {
        valid: false,
        error:
          lang === 'fr'
            ? 'Numéro Mobile Money invalide. Utilisez un format Malagasy à 10 chiffres (ex : 034 12 345 67).'
            : 'Invalid Madagascar Mobile Money number. Expected 10 digits (e.g. 034 12 345 67).',
      };
    }

    if (digitsPin.length !== 4) {
      return {
        valid: false,
        error:
          lang === 'fr'
            ? 'Veuillez saisir votre code secret / validation Mobile Money à 4 chiffres.'
            : 'Please enter a 4-digit Mobile Money authorization PIN.',
      };
    }

    return {
      valid: true,
      summary: {
        cardholderName: cleanName.slice(0, 80),
        last4: digitsPhone.slice(-4),
        expiry: '1229',
        receiptEmail: cleanEmail.slice(0, 120),
      },
    };
  }

  const digitsCard = input.cardNumber.replace(/\D/g, '');
  const digitsExpiry = input.expiry.replace(/\D/g, '');
  const digitsCvv = input.cvv.replace(/\D/g, '');

  if (digitsCard.length < 12 || digitsCard.length > 19) {
    return {
      valid: false,
      error:
        lang === 'fr'
          ? 'Le numéro de carte doit contenir entre 12 et 19 chiffres.'
          : 'Card number must contain 12 to 19 digits.',
    };
  }

  if (digitsExpiry.length !== 4) {
    return {
      valid: false,
      error:
        lang === 'fr'
          ? 'La date d’expiration doit être au format MMAA (4 chiffres).'
          : 'Expiry date must follow MMYY format (4 digits).',
    };
  }

  const expMonth = Number(digitsExpiry.slice(0, 2));
  if (expMonth < 1 || expMonth > 12) {
    return {
      valid: false,
      error:
        lang === 'fr'
          ? 'Mois d’expiration invalide (01–12).'
          : 'Invalid expiration month (01–12).',
    };
  }

  if (digitsCvv.length < 3 || digitsCvv.length > 4) {
    return {
      valid: false,
      error:
        lang === 'fr'
          ? 'Le code CVV doit comporter 3 ou 4 chiffres.'
          : 'CVV must be 3 or 4 digits.',
    };
  }

  return {
    valid: true,
    summary: {
      cardholderName: cleanName.slice(0, 80),
      last4: digitsCard.slice(-4),
      expiry: digitsExpiry,
      receiptEmail: cleanEmail.slice(0, 120),
    },
  };
}
