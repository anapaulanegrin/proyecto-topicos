import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@apollo/client';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Film,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { ASK_CINEPHILE } from '../graphql/mutations.js';
import { useSystemStatus } from '../context/SystemStatusContext.jsx';
import { getUserInitials, useUser } from '../context/UserContext.jsx';
import MoviePoster from './MoviePoster.jsx';

const QUICK_PROMPTS = [
  'Recomiéndame una película de ciencia ficción de los años 90 con un giro inesperado',
  '¿Qué comedia inteligente me sugerís para ver hoy?',
  'Busco un thriller psicológico con gran puntuación en IMDb',
];

export default function CinephileDrawer() {
  const { isReady } = useSystemStatus();
  const { activeUser } = useUser();

  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([]);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

  const [askCinephile, { loading }] = useMutation(ASK_CINEPHILE);

  useEffect(() => {
    if (isOpen) {
      window.setTimeout(() => textareaRef.current?.focus(), 60);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, loading, isOpen]);

  async function sendMessage(rawText) {
    const text = String(rawText ?? input).trim();
    if (!text || loading) return;

    const userMsg = {
      id: `user-${Date.now()}`,
      role: 'user',
      text,
    };

    const historyPayload = messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');

    try {
      const { data } = await askCinephile({
        variables: {
          message: text,
          userId: activeUser?.userId || undefined,
          history: historyPayload,
        },
      });

      const reply = data?.askCinephile;
      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          text:
            reply?.answer ||
            'No pude generar una respuesta para tu consulta. Probá reformular tu pregunta.',
          suggestedMovies: reply?.suggestedMovies ?? [],
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          role: 'error',
          text:
            err?.message ||
            'El Asistente Cinéfilo IA no está disponible en este momento. Verificá la configuración de Gemini o intentá de nuevo.',
        },
      ]);
    }
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendMessage(input);
    }
  }

  const firstName = activeUser?.userName?.split(/\s+/)[0] || 'Vos';
  const initials = getUserInitials(activeUser?.userName, activeUser?.userId);

  return (
    <>
      {!isOpen ? (
        <div className="group fixed bottom-6 right-6 z-40 flex items-center">
          <span
            role="tooltip"
            className="pointer-events-none mr-3 flex translate-x-1 items-center whitespace-nowrap rounded-lg border border-[#262C3A] bg-[#151922] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] opacity-0 shadow-xl shadow-black/60 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100 group-focus-within:translate-x-0 group-focus-within:opacity-100"
          >
            Asistente cinéfilo
            <span
              aria-hidden="true"
              className="absolute -right-1.5 h-2.5 w-2.5 rotate-45 border-r border-t border-[#262C3A] bg-[#151922]"
            />
          </span>
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            aria-label="Abrir Asistente Cinéfilo IA"
            className="relative flex h-14 w-14 items-center justify-center rounded-full bg-[#E50914] text-white shadow-2xl shadow-[#E50914]/40 transition-transform duration-200 hover:scale-105 hover:bg-[#F6121D] focus:outline-none focus:ring-2 focus:ring-white/40"
          >
            <MessageSquare className="h-6 w-6" />
            <span className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[#0B0D12] bg-[#F8FAFC] text-[#E50914]">
              <Sparkles className="h-2.5 w-2.5" />
            </span>
          </button>
        </div>
      ) : null}

      {isOpen ? (
        <aside
          aria-label="Asistente Cinéfilo IA"
          className="fixed bottom-4 right-4 z-50 flex h-[620px] max-h-[calc(100vh-32px)] w-[440px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-2xl border border-[#262C3A] bg-[#11151E] shadow-2xl shadow-black/80"
        >
          <div className="flex items-center justify-between gap-3 bg-[#151922] px-5 py-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E50914]/40 bg-[#251218] text-[#E50914]">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#F8FAFC]">Asistente Cinéfilo IA</h2>
                <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#94A3B8]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                  <span>
                    {isReady
                      ? 'Conectado al catálogo curado · Gemini'
                      : 'Conectado al catálogo · Gemini'}
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Cerrar Asistente Cinéfilo IA"
              className="rounded-lg p-1.5 text-[#94A3B8] transition-colors hover:bg-[#1E2433] hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex items-center justify-between border-y border-[#262C3A] bg-[#0D1017] px-5 py-2.5 text-xs text-[#94A3B8]">
            <span className="inline-flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-[#10B981]" />
              <span>Recomendaciones basadas en el catálogo</span>
            </span>
            <Film className="h-4 w-4 text-[#64748B]" />
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            <div className="flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#64748B]">
              <div className="h-px flex-1 bg-[#262C3A]" />
              <span>Hoy</span>
              <div className="h-px flex-1 bg-[#262C3A]" />
            </div>

            {messages.length === 0 ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E50914]/35 bg-[#251218] text-[#E50914]">
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-semibold text-[#F8FAFC]">Cinéfilo IA</span>
                  <span className="rounded border border-[#262C3A] bg-[#151922] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                    Para vos
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-[#CBD5E1]">
                  ¡Hola {firstName}! Contame qué tenés ganas de ver (género, época, director, clima
                  o películas que te gustaron) y te sugiero títulos reales de nuestro catálogo.
                </p>
                <div className="space-y-2 pt-1">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                    Sugerencias rápidas
                  </p>
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => sendMessage(prompt)}
                      className="block w-full rounded-xl border border-[#262C3A] bg-[#151922] px-3.5 py-2.5 text-left text-xs text-[#CBD5E1] transition-colors hover:border-[#E50914]/40 hover:bg-[#1E2433] hover:text-white"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="space-y-2">
                    <div className="flex items-center justify-end gap-2">
                      <span className="text-xs text-[#94A3B8]">
                        <strong className="font-semibold text-[#F8FAFC]">{firstName}</strong> · vos
                      </span>
                      <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#D2B490] to-[#9E7E5C] text-[10px] font-bold text-[#151922]">
                        {initials}
                      </div>
                    </div>
                    <div className="ml-8 rounded-2xl rounded-tr-sm border border-[#E50914]/25 bg-[#31171F] px-4 py-3 text-sm leading-relaxed text-[#F8FAFC]">
                      {msg.text}
                    </div>
                  </div>
                );
              }

              if (msg.role === 'error') {
                return (
                  <div
                    key={msg.id}
                    className="flex items-start gap-2.5 rounded-xl border border-[#F59E0B]/40 bg-[#292011] p-3.5 text-xs text-[#FDE68A]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
                    <span>{msg.text}</span>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E50914]/35 bg-[#251218] text-[#E50914]">
                      <Sparkles className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-xs font-semibold text-[#F8FAFC]">Cinéfilo IA</span>
                    <span className="rounded border border-[#262C3A] bg-[#151922] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                      Para vos
                    </span>
                  </div>

                  <p className="whitespace-pre-line text-sm leading-relaxed text-[#E2E8F0]">
                    {msg.text}
                  </p>

                  {msg.suggestedMovies?.length > 0 ? (
                    <div className="space-y-2.5 pt-1">
                      {msg.suggestedMovies.map((movie) => {
                        const imdbVal =
                          typeof movie.imdb?.rating === 'number'
                            ? movie.imdb.rating.toFixed(1)
                            : null;
                        const ratingVal =
                          imdbVal ||
                          (typeof movie.communityRating === 'number'
                            ? movie.communityRating.toFixed(1)
                            : null);

                        return (
                          <Link
                            key={movie.id}
                            to={`/movie/${movie.id}`}
                            className="group flex gap-3.5 rounded-xl border border-[#262C3A] bg-[#151922] p-3 transition-colors hover:border-[#E50914]/50 hover:bg-[#1E2433]"
                          >
                            <div className="w-16 shrink-0">
                              <MoviePoster
                                poster={movie.poster}
                                imdbId={movie.imdb?.id}
                                title={movie.title}
                                year={movie.year}
                                className="rounded-md"
                              />
                            </div>
                            <div className="flex min-w-0 flex-1 flex-col justify-between">
                              <div>
                                <div className="flex items-start justify-between gap-2">
                                  <h4 className="truncate text-sm font-bold text-[#F8FAFC] group-hover:text-white">
                                    {movie.title}
                                  </h4>
                                  {ratingVal ? (
                                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#F59E0B]">
                                      <Star className="h-3.5 w-3.5 fill-[#F59E0B] text-[#F59E0B]" />
                                      {ratingVal}
                                      <span className="text-[11px] font-normal text-[#94A3B8]">
                                        {imdbVal ? 'IMDb' : 'Com.'}
                                      </span>
                                    </span>
                                  ) : null}
                                </div>
                                <p className="mt-0.5 truncate text-xs text-[#94A3B8]">
                                  {[movie.year, movie.genres?.slice(0, 2).join(' · ')]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              </div>

                              <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#E50914] transition-transform group-hover:translate-x-0.5">
                                Ver ficha
                                <ArrowRight className="h-3.5 w-3.5" />
                              </span>
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}

            {loading ? (
              <div className="flex items-center gap-2.5 text-xs text-[#94A3B8]">
                <Loader2 className="h-4 w-4 animate-spin text-[#E50914]" />
                <span>Cinéfilo IA está buscando en el catálogo...</span>
              </div>
            ) : null}

            <div ref={messagesEndRef} />
          </div>

          <div className="border-t border-[#262C3A] bg-[#0D1017] p-4">
            <div className="flex items-end gap-2 rounded-xl border border-[#262C3A] bg-[#151922] p-2 focus-within:border-[#E50914]/70">
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                disabled={loading}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Preguntale algo al asistente cinéfilo..."
                className="max-h-28 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-[#F8FAFC] placeholder-[#64748B] focus:outline-none disabled:opacity-50"
              />
              <button
                type="button"
                disabled={loading || !input.trim()}
                onClick={() => sendMessage(input)}
                aria-label="Enviar mensaje"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E50914] text-white transition-colors hover:bg-[#F6121D] disabled:cursor-not-allowed disabled:bg-[#3B1820] disabled:text-[#94A3B8]"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-center text-[11px] text-[#64748B]">
              Enter para enviar · Shift + Enter para nueva línea
            </p>
          </div>
        </aside>
      ) : null}
    </>
  );
}
