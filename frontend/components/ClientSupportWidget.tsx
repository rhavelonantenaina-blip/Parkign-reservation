import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  MessageCircle,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import {
  AppTab,
  formatAriary,
  Lang,
  ParkingGarage,
} from '@backend';

interface ClientSupportWidgetProps {
  lang: Lang;
  garages: ParkingGarage[];
  isAuthenticated: boolean;
  onNavigateTab: (tab: AppTab) => void;
  onOpenAuth: (mode: 'login' | 'signup') => void;
}

interface SupportAction {
  label: string;
  onClick: () => void;
}

interface SupportMessage {
  id: string;
  sender: 'assistant' | 'client';
  text: string;
  action?: SupportAction;
}

type SupportTopicId =
  | 'booking'
  | 'pricing'
  | 'navigation'
  | 'policy'
  | 'sites';

function normalizeQuery(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function ClientSupportWidget({
  lang,
  garages,
  isAuthenticated,
  onNavigateTab,
  onOpenAuth,
}: ClientSupportWidgetProps) {
  const isFr = lang === 'fr';
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const catalogFacts = useMemo(() => {
    const active = garages.filter((g) => (g.status ?? 'active') === 'active');
    const sortedByPrice = [...active].sort((a, b) => a.hourlyRate - b.hourlyRate);
    const cheapest = sortedByPrice[0] || null;
    const mostExpensive = sortedByPrice[sortedByPrice.length - 1] || null;
    const open247 = active.filter((g) => g.hours.includes('24/7'));
    const withEv = active.filter((g) => g.evChargers);
    const covered = active.filter((g) => g.covered);
    return {
      active,
      cheapest,
      mostExpensive,
      open247,
      withEv,
      covered,
    };
  }, [garages]);

  const welcomeMessage = useMemo<SupportMessage>(
    () => ({
      id: 'welcome',
      sender: 'assistant',
      text: isFr
        ? `Bonjour ! Je suis l’assistant ParkGrid. Posez-moi vos questions sur nos ${catalogFacts.active.length} parkings à Antananarivo, les tarifs en Ariary, le Pass QR, l’itinéraire GPS ou l’annulation.`
        : `Hello! I'm the ParkGrid virtual assistant. Ask me about our ${catalogFacts.active.length} parking sites, MGA pricing, QR Pass, live GPS routing, or cancellation rules.`,
    }),
    [isFr, catalogFacts.active.length],
  );

  useEffect(() => {
    setMessages((prev) => (prev.length === 0 ? [welcomeMessage] : prev));
  }, [welcomeMessage]);

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open]);

  const quickTopics: Array<{ id: SupportTopicId; label: string; question: string }> =
    useMemo(
      () =>
        isFr
          ? [
              {
                id: 'booking',
                label: 'Comment réserver ?',
                question: 'Comment réserver une place de parking ?',
              },
              {
                id: 'pricing',
                label: 'Tarifs & paiement',
                question: 'Quels sont les tarifs et moyens de paiement ?',
              },
              {
                id: 'navigation',
                label: 'Pass QR & GPS',
                question: 'Comment utiliser le Pass QR et le suivi GPS ?',
              },
              {
                id: 'policy',
                label: 'Annuler / prolonger',
                question: 'Puis-je annuler ou prolonger ma réservation ?',
              },
              {
                id: 'sites',
                label: 'Sites, 24/7 & VE',
                question: 'Quels parkings sont ouverts 24/7 ou ont des bornes VE ?',
              },
            ]
          : [
              {
                id: 'booking',
                label: 'How to book?',
                question: 'How do I reserve a parking spot?',
              },
              {
                id: 'pricing',
                label: 'Rates & payment',
                question: 'What are the hourly rates and payment methods?',
              },
              {
                id: 'navigation',
                label: 'QR Pass & GPS',
                question: 'How do the QR Pass and live GPS route work?',
              },
              {
                id: 'policy',
                label: 'Cancel / extend',
                question: 'Can I cancel or extend my booking?',
              },
              {
                id: 'sites',
                label: 'Sites, 24/7 & EV',
                question: 'Which garages are open 24/7 or have EV chargers?',
              },
            ],
      [isFr],
    );

  const buildReplyForQuery = (
    rawQuery: string,
    explicitTopic?: SupportTopicId,
  ): Omit<SupportMessage, 'id' | 'sender'> => {
    const q = normalizeQuery(rawQuery);

    // Check if the client mentions a specific garage name or district
    const matchedGarage = catalogFacts.active.find((g) => {
      const hay = normalizeQuery(`${g.name} ${g.address} ${g.city}`);
      const tokens = q.split(/\s+/).filter((w) => w.length >= 4);
      return tokens.some((tok) => hay.includes(tok));
    });

    if (
      matchedGarage &&
      !explicitTopic &&
      !q.includes('annul') &&
      !q.includes('prolong') &&
      !q.includes('compte')
    ) {
      return {
        text: isFr
          ? `${matchedGarage.name} (${matchedGarage.address}) : tarif ${formatAriary(matchedGarage.hourlyRate)}/h, horaires ${matchedGarage.hours}. ${matchedGarage.covered ? 'Parking couvert' : 'Plein air'} · ${matchedGarage.evChargers ? 'Bornes VE disponibles' : 'Sans borne VE'} · 30 places numérotées.`
          : `${matchedGarage.name} (${matchedGarage.address}): ${formatAriary(matchedGarage.hourlyRate)}/hr, hours ${matchedGarage.hours}. ${matchedGarage.covered ? 'Covered' : 'Open air'} · ${matchedGarage.evChargers ? 'EV chargers available' : 'Standard bays'} · 30 numbered spots.`,
        action: {
          label: isFr ? 'Voir ce site sur la carte' : 'View on map',
          onClick: () => {
            onNavigateTab('map');
            setOpen(false);
          },
        },
      };
    }

    if (
      explicitTopic === 'booking' ||
      /\b(reserv|place|creneau|panier|combien|maximum|3 places|book|spot|slot|how)\b/.test(
        q,
      )
    ) {
      return {
        text: isFr
          ? 'Vous pouvez réserver de 1 à 3 places simultanément par créneaux de 30 minutes : 1) Choisissez votre parking sur Carte & Sites, 2) Sélectionnez la date et vos places libres dans la grille (30 places/site), 3) Connectez-vous ou créez un compte pour confirmer et recevoir votre Pass QR.'
          : 'You can reserve 1 to 3 spots at once in 30-minute intervals: 1) Pick a garage on Map & Garages, 2) Select open spots in the 30-bay grid, 3) Sign in to confirm payment and receive your QR Pass.',
        action: {
          label: isFr ? 'Ouvrir la grille des places' : 'Open spot grid',
          onClick: () => {
            onNavigateTab('grid');
            setOpen(false);
          },
        },
      };
    }

    if (
      explicitTopic === 'pricing' ||
      /\b(tarif|prix|ariary|mga|payer|paiement|mvola|orange|airtel|carte|visa|frais|cher|eco|price|rate|pay|fee)\b/.test(
        q,
      )
    ) {
      const rangeText =
        catalogFacts.cheapest && catalogFacts.mostExpensive
          ? isFr
            ? `Nos tarifs horaires vont de ${formatAriary(catalogFacts.cheapest.hourlyRate)}/h (${catalogFacts.cheapest.name}) à ${formatAriary(catalogFacts.mostExpensive.hourlyRate)}/h (${catalogFacts.mostExpensive.name}), plus 8 % de frais de service.`
            : `Hourly rates range from ${formatAriary(catalogFacts.cheapest.hourlyRate)}/hr (${catalogFacts.cheapest.name}) to ${formatAriary(catalogFacts.mostExpensive.hourlyRate)}/hr (${catalogFacts.mostExpensive.name}), plus an 8% service fee.`
          : '';
      return {
        text: isFr
          ? `${rangeText} Paiements acceptés : MVola (034/038), Orange Money (032/037), Airtel Money (033) et carte bancaire (Visa / Mastercard), avec e-reçu immédiat.`
          : `${rangeText} Accepted payment channels: MVola, Orange Money, Airtel Money, and Visa / Mastercard, with instant e-receipt.`,
        action: {
          label: isFr ? 'Comparer les parkings' : 'Compare garages',
          onClick: () => {
            onNavigateTab('map');
            setOpen(false);
          },
        },
      };
    }

    if (
      explicitTopic === 'navigation' ||
      /\b(qr|pass|itineraire|gps|google maps|route|sms|alerte|rappel|entree|barriere|navigate)\b/.test(
        q,
      )
    ) {
      return {
        text: isFr
          ? 'Dès la confirmation, votre Pass QR unique (code PRK-…) est disponible dans Mes réservations. Vous pouvez lancer le suivi d’itinéraire en direct vers le parking (avec estimation du trajet) et activer le rappel SMS automatique 15 minutes avant la fin du créneau.'
          : 'Once confirmed, your unique QR Pass (PRK-… code) appears in My Reservations. You can launch live route tracking to the garage and enable automatic SMS reminders 15 minutes before expiry.',
        action: {
          label: isFr ? 'Voir mes réservations' : 'Open my bookings',
          onClick: () => {
            onNavigateTab('reservations');
            setOpen(false);
          },
        },
      };
    }

    if (
      explicitTopic === 'policy' ||
      /\b(annul|rembours|prolong|modifier|t-1|heure|retard|cancel|extend|refund|policy)\b/.test(
        q,
      )
    ) {
      return {
        text: isFr
          ? 'Prolongation : ajoutez +30 min ou +1h à tout moment depuis Mes réservations si la place reste libre. Annulation : possible sans frais jusqu’à 1 heure avant l’heure d’arrivée (règle T - 1 h) ; passée cette limite, la place est verrouillée pour votre arrivée.'
          : 'Extensions: add +30 min or +1h anytime in My Reservations if the bay stays open. Cancellation: allowed free up to 1 hour before start time (T - 1h policy); within 1 hour of arrival, cancellation locks.',
        action: {
          label: isFr ? 'Gérer mes réservations' : 'Manage bookings',
          onClick: () => {
            onNavigateTab('reservations');
            setOpen(false);
          },
        },
      };
    }

    if (
      explicitTopic === 'sites' ||
      /\b(site|parking|ouvert|24|horaire|borne|electrique|ve|couvert|adresse|quartier|ev|open|hour|covered)\b/.test(
        q,
      )
    ) {
      const open247Names =
        catalogFacts.open247.map((g) => g.name).join(', ') ||
        (isFr ? 'aucun pour le moment' : 'none currently');
      return {
        text: isFr
          ? `${catalogFacts.active.length} sites actifs à Antananarivo. Ouverts 24/7 : ${open247Names}. ${catalogFacts.covered.length} parkings couverts et ${catalogFacts.withEv.length} sites équipés de bornes de recharge VE.`
          : `${catalogFacts.active.length} active facilities in Antananarivo. Open 24/7: ${open247Names}. ${catalogFacts.covered.length} covered garages and ${catalogFacts.withEv.length} sites with EV chargers.`,
        action: {
          label: isFr ? 'Explorer la carte' : 'Explore map',
          onClick: () => {
            onNavigateTab('map');
            setOpen(false);
          },
        },
      };
    }

    if (/\b(compte|connexion|inscri|connect|login|signup|profil|account)\b/.test(q)) {
      return {
        text: isFr
          ? isAuthenticated
            ? 'Votre compte est déjà connecté : vos réservations, votre Pass QR et vos alertes SMS sont synchronisés en temps réel.'
            : 'La connexion ou création de compte (e-mail ou Google) protège votre Pass QR, vos e-reçus et vos alertes SMS.'
          : isAuthenticated
            ? 'Your account is active: your bookings, QR Pass, and SMS alerts sync in real time.'
            : 'Signing in or creating an account protects your QR Pass, e-receipts, and SMS alerts.',
        action: !isAuthenticated
          ? {
              label: isFr ? 'Connexion / Créer un compte' : 'Sign in / Sign up',
              onClick: () => {
                setOpen(false);
                onOpenAuth('login');
              },
            }
          : undefined,
      };
    }

    return {
      text: isFr
        ? 'Je peux vous renseigner sur la réservation (1 à 3 places, créneaux de 30 min), les tarifs en Ariary (MVola, Orange Money, Airtel Money, carte), le Pass QR, l’itinéraire GPS en direct et l’annulation T-1h. Choisissez un thème ci-dessous ou précisez un quartier (Analakely, Ankatso, Anosy, Ambodivona, Ivato).'
        : 'I can help with booking (1–3 spots, 30-min slots), MGA rates & mobile money payments, QR Pass & live GPS tracking, or T-1h cancellation rules. Pick a topic below or ask about a specific district.',
    };
  };

  const sendQuestion = (questionText: string, explicitTopic?: SupportTopicId) => {
    const clean = questionText.trim();
    if (!clean) return;
    const reply = buildReplyForQuery(clean, explicitTopic);
    const nowId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setMessages((prev) => [
      ...prev,
      { id: `c-${nowId}`, sender: 'client', text: clean },
      { id: `a-${nowId}`, sender: 'assistant', ...reply },
    ]);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    sendQuestion(input);
    setInput('');
  };

  const handleReset = () => {
    setMessages([welcomeMessage]);
    setInput('');
  };

  return (
    <div className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-40 flex flex-col items-end gap-3">
      {open && (
        <section
          aria-label={isFr ? 'Assistant client ParkGrid' : 'ParkGrid customer assistant'}
          className="w-[calc(100vw-2rem)] sm:w-[376px] max-h-[min(74vh,540px)] bg-white border border-zinc-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)]"
        >
          {/* Header */}
          <div className="bg-zinc-950 text-white px-4 py-3.5 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-lime-300 text-zinc-950 flex items-center justify-center shrink-0">
                <MessageCircle className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="font-display text-sm font-bold truncate">
                  {isFr ? 'Assistance ParkGrid' : 'ParkGrid Support'}
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  {isFr
                    ? 'Assistant virtuel · Services & réservations'
                    : 'Virtual assistant · Services & booking'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleReset}
                title={isFr ? 'Nouvelle discussion' : 'Reset chat'}
                aria-label={isFr ? 'Nouvelle discussion' : 'Reset chat'}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={isFr ? 'Fermer l’assistant' : 'Close assistant'}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#f6f6f4]">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.sender === 'client' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[86%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.sender === 'client'
                      ? 'bg-zinc-950 text-white rounded-br-sm'
                      : 'bg-white text-zinc-800 border border-zinc-200/90 rounded-bl-sm'
                  }`}
                >
                  <p className="whitespace-pre-line">{msg.text}</p>
                  {msg.action && (
                    <button
                      type="button"
                      onClick={msg.action.onClick}
                      className="mt-2.5 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-950 font-semibold text-[11px] transition-colors"
                    >
                      <span>{msg.action.label}</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            <div ref={scrollEndRef} />
          </div>

          {/* Quick Topic Buttons */}
          <div className="px-3 py-2 bg-white border-t border-zinc-200/80 flex items-center gap-1.5 overflow-x-auto shrink-0">
            {quickTopics.map((topic) => (
              <button
                key={topic.id}
                type="button"
                onClick={() => sendQuestion(topic.question, topic.id)}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors"
              >
                {topic.label}
              </button>
            ))}
          </div>

          {/* Input Form */}
          <form
            onSubmit={handleSubmit}
            className="p-3 bg-white border-t border-zinc-200 flex items-center gap-2 shrink-0"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                isFr
                  ? 'Posez une question sur nos parkings…'
                  : 'Ask a question about ParkGrid…'
              }
              maxLength={240}
              className="flex-1 min-w-0 px-3.5 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 focus:bg-white"
            />
            <button
              type="submit"
              disabled={!input.trim()}
              aria-label={isFr ? 'Envoyer' : 'Send'}
              className="min-h-[38px] min-w-[38px] px-3 rounded-xl bg-zinc-950 hover:bg-zinc-800 disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </section>
      )}

      {/* Floating Message Bubble Button */}
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => {
            const next = !prev;
            if (next) {
              window.setTimeout(() => inputRef.current?.focus(), 80);
            }
            return next;
          });
        }}
        aria-expanded={open}
        aria-label={
          open
            ? isFr
              ? 'Fermer l’assistant client'
              : 'Close customer assistant'
            : isFr
              ? 'Ouvrir l’assistant client'
              : 'Open customer assistant'
        }
        className="w-13 h-13 rounded-full bg-zinc-950 hover:bg-zinc-800 text-white shadow-xl border border-zinc-800 flex items-center justify-center transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-105 active:scale-95 relative focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-950"
      >
        {open ? (
          <X className="w-5 h-5" />
        ) : (
          <>
            <MessageCircle className="w-5 h-5 text-lime-300" />
            <span className="sr-only">
              {isFr ? 'Assistance client' : 'Customer support'}
            </span>
          </>
        )}
      </button>
    </div>
  );
}
