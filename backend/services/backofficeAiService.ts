import { auth } from '../firebase/client';
import { Lang, StaffRole } from '../domain/types';

export type BackofficeAiTopic =
  | 'all'
  | 'security'
  | 'marketing'
  | 'clientele'
  | 'operations';

export interface BackofficeAiTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface BackofficeAiMetricsContext {
  totalGarages: number;
  activeGarages: number;
  maintenanceGarages: number;
  avgHourlyRateMga: number;
  staffCount: number;
  coveredGaragesCount: number;
  activeReservations: number;
  completedReservations: number;
  cancelledReservations: number;
  totalRevenueMga: number;
  auditEventsCount: number;
  staffRole: StaffRole;
}

export interface AskBackofficeGeminiParams {
  message: string;
  topic: BackofficeAiTopic;
  lang: Lang;
  history: BackofficeAiTurn[];
  context: BackofficeAiMetricsContext;
}

export interface AskBackofficeGeminiResult {
  reply: string;
  model: string;
}

export async function askBackofficeGeminiAssistant(
  params: AskBackofficeGeminiParams,
): Promise<AskBackofficeGeminiResult> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.isAnonymous) {
    throw new Error(
      params.lang === 'fr'
        ? 'Session Backoffice requise pour interroger l’assistant Gemini.'
        : 'Backoffice session required to query the Gemini assistant.',
    );
  }

  const idToken = await currentUser.getIdToken();

  const response = await fetch('/api/backoffice/assistant', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      message: params.message,
      topic: params.topic,
      lang: params.lang,
      history: params.history.slice(-8),
      context: params.context,
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | { ok?: boolean; reply?: string; model?: string; error?: string }
    | null;

  if (!response.ok || !payload?.ok || !payload.reply) {
    throw new Error(
      payload?.error ||
        (params.lang === 'fr'
          ? 'Impossible d’obtenir une réponse de Gemini pour le moment.'
          : 'Unable to get a response from Gemini right now.'),
    );
  }

  return {
    reply: payload.reply,
    model: payload.model || 'gemini-4-hydrogen',
  };
}
