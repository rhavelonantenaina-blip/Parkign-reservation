import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Loader2,
  MessageCircle,
  RotateCcw,
  Send,
  ShieldCheck,
  TrendingUp,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  askBackofficeGeminiAssistant,
  BackofficeAiMetricsContext,
  BackofficeAiTopic,
  BackofficeAiTurn,
  Lang,
} from '@backend';

interface BackofficeGeminiWidgetProps {
  lang: Lang;
  metrics: BackofficeAiMetricsContext;
}

interface AdvisorMessage extends BackofficeAiTurn {
  id: string;
}

function FormattedAdvisorText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-xs leading-relaxed">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} className="h-1" />;
        }
        const cleaned = line.replace(/\*\*(.*?)\*\*/g, '$1');
        if (/^[-*•]\s+/.test(cleaned)) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-zinc-400 select-none">•</span>
              <span>{cleaned.replace(/^[-*•]\s+/, '')}</span>
            </div>
          );
        }
        if (/^\d+\.\s+/.test(cleaned)) {
          return (
            <div key={idx} className="font-medium text-zinc-900">
              {cleaned}
            </div>
          );
        }
        return <p key={idx}>{cleaned}</p>;
      })}
    </div>
  );
}

export function BackofficeGeminiWidget({
  lang,
  metrics,
}: BackofficeGeminiWidgetProps) {
  const isFr = lang === 'fr';
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState<BackofficeAiTopic>('all');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AdvisorMessage[]>([]);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const welcomeMessage = useMemo<AdvisorMessage>(
    () => ({
      id: 'welcome-gemini',
      role: 'assistant',
      text: isFr
        ? 'Bonjour ! Je suis votre conseiller IA Gemini pour le Backoffice ParkGrid. Posez vos questions sur l’amélioration de la sécurité, le marketing à Antananarivo, la fidélisation clientèle, les tarifs MGA ou l’exploitation.'
        : 'Hello! I am your Gemini AI Advisor for ParkGrid Backoffice. Ask me about security hardening, Antananarivo marketing, customer retention, MGA pricing, or operations.',
    }),
    [isFr],
  );

  useEffect(() => {
    setMessages((prev) => (prev.length === 0 ? [welcomeMessage] : prev));
  }, [welcomeMessage]);

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, loading, open]);

  const topicTabs: Array<{
    id: BackofficeAiTopic;
    label: string;
    icon: typeof ShieldCheck;
  }> = useMemo(
    () => [
      { id: 'all', label: isFr ? 'Global' : 'All', icon: MessageCircle },
      { id: 'security', label: isFr ? 'Sécurité' : 'Security', icon: ShieldCheck },
      { id: 'marketing', label: 'Marketing', icon: TrendingUp },
      { id: 'clientele', label: isFr ? 'Clientèle' : 'Customers', icon: Users },
      { id: 'operations', label: isFr ? 'Opérations' : 'Ops', icon: Wrench },
    ],
    [isFr],
  );

  const starterPrompts = useMemo(() => {
    const map: Record<BackofficeAiTopic, string[]> = isFr
      ? {
          all: [
            'Quelles priorités sécurité et croissance recommandes-tu pour ParkGrid ?',
            'Analyse nos indicateurs actuels et propose 3 actions rapides.',
          ],
          security: [
            'Comment renforcer davantage la sécurité du Backoffice et des comptes agents ?',
            'Quels contrôles surveiller dans le journal d’audit et les paiements ?',
          ],
          marketing: [
            'Propose une stratégie marketing locale à Antananarivo (MVola, entreprises, Ivato).',
            'Comment augmenter le taux d’occupation pendant les heures creuses ?',
          ],
          clientele: [
            'Comment réduire les annulations et améliorer la rétention des conducteurs ?',
            'Comment valoriser le Pass QR, les alertes SMS T-15 et le suivi GPS ?',
          ],
          operations: [
            'Comment optimiser l’affectation des agents et les tarifs en Ariary ?',
            'Bonnes pratiques pour gérer la maintenance des sites sans frustrer les clients ?',
          ],
        }
      : {
          all: [
            'What security and growth priorities do you recommend for ParkGrid?',
            'Analyze our current metrics and suggest 3 quick wins.',
          ],
          security: [
            'How can we further harden Backoffice RBAC and agent accounts?',
            'Which audit log and payment anomaly checks should we monitor?',
          ],
          marketing: [
            'Suggest a local Antananarivo marketing plan (MVola, B2B, Ivato airport).',
            'How do we increase off-peak garage occupancy?',
          ],
          clientele: [
            'How can we reduce cancellations and improve driver retention?',
            'How should we position QR Pass, T-15m SMS alerts, and live GPS routing?',
          ],
          operations: [
            'How can we optimize agent coverage and MGA hourly pricing?',
            'Best practices for site maintenance transitions without losing bookings?',
          ],
        };
    return map[topic];
  }, [isFr, topic]);

  const submitQuestion = async (rawQuestion: string) => {
    const clean = rawQuestion.trim();
    if (!clean || loading) return;

    setErrorMsg(null);
    const userMsg: AdvisorMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
    };

    const historyToSend: BackofficeAiTurn[] = messages
      .filter((m) => m.id !== 'welcome-gemini')
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const result = await askBackofficeGeminiAssistant({
        message: clean,
        topic,
        lang,
        history: historyToSend,
        context: metrics,
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `g-${Date.now()}`,
          role: 'assistant',
          text: result.reply,
        },
      ]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isFr
            ? 'Erreur lors de l’appel à Gemini.'
            : 'Error calling Gemini.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(input);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const handleReset = () => {
    setMessages([welcomeMessage]);
    setErrorMsg(null);
    setInput('');
  };

  return (
    <div className="fixed bottom-5 right-4 sm:right-6 z-40 flex flex-col items-end gap-3">
      {open && (
        <section
          aria-label={isFr ? 'Conseiller IA Gemini Backoffice' : 'Backoffice Gemini AI Advisor'}
          className="w-[calc(100vw-2rem)] sm:w-[420px] max-h-[min(78vh,620px)] bg-white border border-zinc-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)]"
        >
          {/* Header */}
          <div className="bg-zinc-950 text-white px-4 py-3.5 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-lime-300 text-zinc-950 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                AI
              </span>
              <div className="min-w-0">
                <div className="font-display text-sm font-bold truncate">
                  {isFr ? 'Conseiller Gemini Backoffice' : 'Backoffice Gemini Advisor'}
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  {isFr
                    ? 'Sécurité · Marketing · Clientèle · Opérations'
                    : 'Security · Marketing · Customers · Ops'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleReset}
                title={isFr ? 'Réinitialiser la session' : 'Reset session'}
                aria-label={isFr ? 'Réinitialiser la session' : 'Reset session'}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={isFr ? 'Fermer le conseiller Gemini' : 'Close Gemini advisor'}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Domain Focus Tabs */}
          <div className="px-3 py-2 bg-zinc-50 border-b border-zinc-200 flex items-center gap-1 overflow-x-auto shrink-0">
            {topicTabs.map((tab) => {
              const Icon = tab.icon;
              const active = topic === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTopic(tab.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-zinc-950 text-white'
                      : 'text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950'
                  }`}
                >
                  <Icon className="w-3 h-3 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#f4f5f7]">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 ${
                    msg.role === 'user'
                      ? 'bg-zinc-950 text-white rounded-br-sm text-xs leading-relaxed'
                      : 'bg-white text-zinc-800 border border-zinc-200 rounded-bl-sm'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <p className="whitespace-pre-line">{msg.text}</p>
                  ) : (
                    <div className="space-y-2">
                      <FormattedAdvisorText text={msg.text} />
                      {msg.id !== 'welcome-gemini' && (
                        <div className="flex justify-end pt-1 border-t border-zinc-100">
                          <button
                            type="button"
                            onClick={() => void handleCopy(msg.id, msg.text)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-950"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-700" />
                                <span className="text-emerald-700">
                                  {isFr ? 'Copié' : 'Copied'}
                                </span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>{isFr ? 'Copier' : 'Copy'}</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex items-start">
                <div className="bg-white border border-zinc-200 rounded-2xl rounded-bl-sm px-3.5 py-2.5 text-xs text-zinc-600 inline-flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-950" />
                  <span>
                    {isFr
                      ? 'Gemini analyse vos indicateurs…'
                      : 'Gemini is analyzing your metrics…'}
                  </span>
                </div>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-900 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span className="leading-relaxed">{errorMsg}</span>
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>

          {/* Starter Prompt Suggestions */}
          <div className="px-3 py-2 bg-white border-t border-zinc-200 space-y-1.5 shrink-0">
            <div className="flex flex-col gap-1">
              {starterPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={loading}
                  onClick={() => void submitQuestion(prompt)}
                  className="text-left px-2.5 py-1.5 rounded-lg bg-zinc-50 hover:bg-zinc-100 border border-zinc-200/80 text-[11px] font-medium text-zinc-800 truncate disabled:opacity-50 transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          {/* Input Form */}
          <form
            onSubmit={handleFormSubmit}
            className="p-3 bg-white border-t border-zinc-200 flex items-end gap-2 shrink-0"
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void submitQuestion(input);
                }
              }}
              placeholder={
                isFr
                  ? 'Question sécurité, marketing, clientèle…'
                  : 'Ask about security, marketing, customers…'
              }
              maxLength={1500}
              className="flex-1 min-w-0 px-3.5 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 focus:bg-white resize-none max-h-24"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label={isFr ? 'Envoyer à Gemini' : 'Send to Gemini'}
              className="min-h-[38px] min-w-[38px] px-3 rounded-xl bg-zinc-950 hover:bg-zinc-800 disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
            </button>
          </form>
        </section>
      )}

      {/* Floating Gemini Bubble Button */}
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
              ? 'Fermer le conseiller Gemini'
              : 'Close Gemini advisor'
            : isFr
              ? 'Ouvrir le conseiller IA Gemini'
              : 'Open Gemini AI advisor'
        }
        className="w-13 h-13 rounded-full bg-zinc-950 hover:bg-zinc-800 text-white shadow-xl border border-zinc-800 flex items-center justify-center transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-105 active:scale-95 relative focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-950"
      >
        {open ? (
          <X className="w-5 h-5" />
        ) : (
          <div className="relative flex items-center justify-center">
            <MessageCircle className="w-5 h-5 text-lime-300" />
            <span className="sr-only">
              {isFr ? 'Conseiller Gemini Backoffice' : 'Backoffice Gemini Advisor'}
            </span>
          </div>
        )}
      </button>
    </div>
  );
}
