import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@apollo/client';
import {
  AlertCircle,
  CheckCircle2,
  Languages,
  Loader2,
  Lock,
  MessageSquare,
  Send,
  Sparkles,
} from 'lucide-react';
import { SUBMIT_REVIEW } from '../../graphql/mutations.js';
import { getUserInitials } from '../../context/UserContext.jsx';
import StarRating from '../StarRating.jsx';
import Pagination from '../Pagination.jsx';
import TranslationControls from './TranslationControls.jsx';

function formatReviewDate(dateStr) {
  if (!dateStr) return '';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export default function MovieReviewsSection({
  movieId,
  sectionRef,
  activeUser,
  isReady,
  isColdStart,
  communityRating,
  reviewsList,
  reviewsTotal,
  reviewsPage,
  reviewsTotalPages,
  reviewsPerPage,
  reviewsLoading,
  onPageChange,
  onAfterSubmit,
  activeTranslatedLang,
  translatedReviewMap,
  targetLang,
  translating,
  translationError,
  onTranslate,
  onResetTranslation,
  onLanguageChange,
}) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [formError, setFormError] = useState('');
  const [submitAck, setSubmitAck] = useState(false);

  const refetchTimerRef = useRef(null);
  const ackTimerRef = useRef(null);

  const [submitReviewMutation, { loading: submitting }] = useMutation(SUBMIT_REVIEW);

  useEffect(() => {
    setRating(0);
    setComment('');
    setFormError('');
    setSubmitAck(false);
    if (ackTimerRef.current) window.clearTimeout(ackTimerRef.current);
  }, [movieId]);

  useEffect(() => {
    return () => {
      if (refetchTimerRef.current) window.clearTimeout(refetchTimerRef.current);
      if (ackTimerRef.current) window.clearTimeout(ackTimerRef.current);
    };
  }, []);

  async function handleReviewSubmit(event) {
    event.preventDefault();
    setFormError('');
    setSubmitAck(false);

    if (!isReady) {
      setFormError('El sistema aún está en curación/indexación. Intentá nuevamente cuando alcance READY.');
      return;
    }
    if (!activeUser?.userId) {
      setFormError('Seleccioná un perfil de usuario en la barra superior antes de publicar.');
      return;
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      setFormError('Seleccioná una calificación entre 1 y 5 estrellas.');
      return;
    }
    const cleanComment = comment.trim();
    if (!cleanComment) {
      setFormError('Escribí un comentario antes de publicar tu valoración.');
      return;
    }

    try {
      const { data } = await submitReviewMutation({
        variables: {
          userId: activeUser.userId,
          userName: activeUser.userName,
          movieId,
          rating,
          comment: cleanComment,
        },
      });

      if (data?.submitReview?.accepted) {
        setSubmitAck(true);
        setRating(0);
        setComment('');
        onPageChange(1);

        // Espera breve para reflejar la escritura asincrónica del worker.
        if (refetchTimerRef.current) window.clearTimeout(refetchTimerRef.current);
        refetchTimerRef.current = window.setTimeout(() => {
          onAfterSubmit();
        }, 1500);

        if (ackTimerRef.current) window.clearTimeout(ackTimerRef.current);
        ackTimerRef.current = window.setTimeout(() => {
          setSubmitAck(false);
        }, 4000);
      }
    } catch (err) {
      setFormError(err?.message || 'No se pudo enviar tu reseña. Intentá nuevamente.');
    }
  }

  const reviewStart = reviewsTotal === 0 ? 0 : (reviewsPage - 1) * reviewsPerPage + 1;
  const reviewEnd = Math.min(reviewsPage * reviewsPerPage, reviewsTotal);

  return (
    <section
      id="review-form-section"
      ref={sectionRef}
      className="mx-auto mt-14 max-w-7xl scroll-mt-24 px-4 sm:px-6 lg:px-8"
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="lg:col-span-5 xl:col-span-4">
          <div className="sticky top-24 rounded-2xl border border-[#262C3A] bg-[#151922] p-6">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#94A3B8]">
              <MessageSquare className="h-3.5 w-3.5 text-[#E50914]" />
              <span>Tu opinión también cuenta</span>
            </div>

            <h3 className="mt-2.5 text-xl font-bold text-[#F8FAFC]">
              Dejar valoración como{' '}
              <span className="font-mono text-base text-[#94A3B8]">
                {activeUser?.userId || '...'}
              </span>
            </h3>

            {activeUser ? (
              <div className="mt-4 flex items-center gap-3 border-b border-[#262C3A] pb-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#D2B490] to-[#9E7E5C] text-xs font-bold text-[#151922]">
                  {getUserInitials(activeUser.userName, activeUser.userId)}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-[#F8FAFC]">
                    {activeUser.userName}
                  </div>
                  <div className="text-xs text-[#64748B]">Publicando con tu identidad activa</div>
                </div>
              </div>
            ) : null}

            {isColdStart || !isReady ? (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#F59E0B]/40 bg-[#292011] p-3.5 text-xs text-[#FDE68A]">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
                <span>
                  La emisión de nuevas valoraciones está pausada durante el arranque en frío y se
                  habilitará automáticamente cuando el sistema alcance{' '}
                  <strong className="font-mono">READY</strong>.
                </span>
              </div>
            ) : null}

            <form onSubmit={handleReviewSubmit} className="mt-5 space-y-5">
              <div>
                <label className="block text-xs font-medium text-[#CBD5E1]">
                  ¿Qué te pareció la película?
                </label>
                <div className="mt-2.5 flex items-center gap-3">
                  <StarRating
                    value={rating}
                    onChange={setRating}
                    size="lg"
                    disabled={!isReady || submitting}
                  />
                  <span className="text-xs text-[#64748B]">
                    {rating > 0 ? `${rating} / 5` : 'Tu puntuación'}
                  </span>
                </div>
              </div>

              <div>
                <label htmlFor="review-comment" className="block text-xs font-medium text-[#CBD5E1]">
                  Tu reseña
                </label>
                <textarea
                  id="review-comment"
                  rows={5}
                  maxLength={1200}
                  value={comment}
                  disabled={!isReady || submitting}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="¿Una escena inolvidable? ¿Te hizo reír o pensar? Contanos qué te pareció, sin spoilers..."
                  className="mt-2 w-full resize-none rounded-xl border border-[#262C3A] bg-[#0B0D12] p-3.5 text-sm text-[#F8FAFC] placeholder-[#64748B] focus:border-[#E50914] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                />
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#64748B]">
                  <span>Una buena reseña no necesita spoilers.</span>
                  <span className="font-mono">{comment.length}/1200</span>
                </div>
              </div>

              {formError ? (
                <div className="flex items-start gap-2 rounded-lg border border-[#E50914]/40 bg-[#E50914]/10 p-3 text-xs text-[#FCA5A5]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E50914]" />
                  <span>{formError}</span>
                </div>
              ) : null}

              {submitAck ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-[#10B981]/50 bg-[#10B981]/10 p-3.5 text-xs text-[#A7F3D0]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                  <div>
                    <p className="font-semibold text-[#10B981]">¡Valoración enviada!</p>
                    <p className="mt-0.5 text-[#D1FAE5]">
                      Tu voto y reseña se están procesando y aparecerán en unos instantes.
                    </p>
                  </div>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={!isReady || submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#E50914] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#F6121D] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {submitting ? 'Enviando...' : 'Publicar voto y reseña'}
              </button>
            </form>
          </div>
        </div>

        <div className="lg:col-span-7 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-2xl font-extrabold tracking-tight text-[#F8FAFC]">
                Reseñas de la comunidad{' '}
                <span className="font-mono text-lg font-medium text-[#64748B]">
                  ({reviewsTotal})
                </span>
              </h2>
              {activeTranslatedLang ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#C4B5FD]">
                  {translating ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  {translating
                    ? `Traduciendo página ${reviewsPage}...`
                    : `Traducidas con IA (${activeTranslatedLang.toUpperCase()})`}
                </span>
              ) : null}
            </div>

            {reviewsTotal > 0 ? (
              <TranslationControls
                compact
                targetLang={targetLang}
                isTranslated={Boolean(activeTranslatedLang)}
                translating={translating}
                onTranslate={onTranslate}
                onReset={onResetTranslation}
                onLanguageChange={onLanguageChange}
                resetLabel="Ver originales"
                selectAriaLabel="Idioma destino para traducir reseñas"
              />
            ) : null}
          </div>

          {translationError ? (
            <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/40 bg-[#292011] px-4 py-3 text-xs text-[#FDE68A]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
              <span>{translationError}</span>
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center gap-6 rounded-xl border border-[#262C3A] bg-[#151922] px-6 py-5">
            <div className="flex items-center gap-4">
              <div className="flex items-baseline gap-1">
                <span className="text-4xl font-extrabold tracking-tight text-[#F8FAFC]">
                  {typeof communityRating === 'number' ? communityRating.toFixed(1) : '—'}
                </span>
                <span className="text-sm font-medium text-[#64748B]">/5</span>
              </div>
              <div>
                <StarRating readOnly value={communityRating || 0} size="sm" />
                <p className="mt-1 text-xs text-[#94A3B8]">
                  {communityRating >= 3.5
                    ? 'La comunidad la recomienda'
                    : reviewsTotal > 0
                      ? 'Promedio de la comunidad'
                      : 'Sin valoraciones todavía'}
                </p>
              </div>
            </div>

            <div className="hidden h-10 w-px bg-[#262C3A] sm:block" />

            <div className="text-xs">
              <p className="font-medium text-[#94A3B8]">
                {reviewsTotal} {reviewsTotal === 1 ? 'mirada.' : 'miradas.'}
              </p>
              <p className="mt-0.5 font-semibold text-[#F8FAFC]">Una misma película.</p>
            </div>
          </div>

          <div
            className={`mt-5 space-y-4 transition-opacity duration-200 ${
              reviewsLoading ? 'opacity-60' : 'opacity-100'
            }`}
          >
            {reviewsLoading && reviewsList.length === 0 ? (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-[#262C3A] bg-[#151922]/70 p-8 text-sm text-[#94A3B8]">
                <Loader2 className="h-4 w-4 animate-spin text-[#E50914]" />
                Cargando reseñas...
              </div>
            ) : reviewsList.length === 0 ? (
              <div className="rounded-xl border border-[#262C3A] bg-[#151922]/70 p-8 text-center text-sm text-[#94A3B8]">
                Todavía no hay reseñas comunitarias para esta película. ¡Sé el primero en opinar!
              </div>
            ) : (
              reviewsList.map((review) => {
                const isOwn =
                  Boolean(activeUser?.userId) && review.userId === activeUser.userId;
                const isLlmImputed = review.source === 'LLM_IMPUTED';
                const translatedText = translatedReviewMap.get(review.id);

                return (
                  <article
                    key={review.id}
                    className="rounded-xl border border-[#262C3A] bg-[#151922] p-5 transition-colors hover:border-[#333C4F]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                            isOwn
                              ? 'bg-gradient-to-br from-[#D2B490] to-[#9E7E5C] text-[#151922]'
                              : 'border border-[#A78BFA]/30 bg-[#A78BFA]/20 text-[#DDD6FE]'
                          }`}
                        >
                          {getUserInitials(review.userName, review.userId)}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[#F8FAFC]">
                              {review.userName || 'Anónimo'}
                            </span>
                            {isOwn ? (
                              <span className="rounded border border-[#262C3A] bg-[#1E2433] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#CBD5E1]">
                                VOS
                              </span>
                            ) : null}
                            {isLlmImputed ? (
                              <span
                                title="Esta reseña no tenía calificación en el dataset original; las estrellas fueron inferidas por Gemini a partir del texto."
                                className="inline-flex items-center gap-1 rounded border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#C4B5FD]"
                              >
                                <Sparkles className="h-2.5 w-2.5" />
                                Puntaje inferido con IA
                              </span>
                            ) : null}
                          </div>
                          <div className="font-mono text-xs text-[#64748B]">
                            {review.userId || 'anónimo'}
                          </div>
                        </div>
                      </div>

                      <div className="text-right">
                        <StarRating readOnly value={review.rating} size="xs" />
                        {review.date ? (
                          <div className="mt-1 font-mono text-[11px] text-[#64748B]">
                            {formatReviewDate(review.date)}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <p className="mt-3.5 text-sm leading-relaxed text-[#CBD5E1]">
                      {translatedText || review.comment}
                    </p>

                    {translatedText ? (
                      <div className="mt-2 inline-flex items-center gap-1 text-[11px] text-[#8B5CF6]">
                        <Languages className="h-3 w-3" />
                        <span>Traducido automáticamente</span>
                      </div>
                    ) : null}
                  </article>
                );
              })
            )}
          </div>

          <Pagination
            page={reviewsPage}
            totalPages={reviewsTotalPages}
            onPageChange={onPageChange}
            summaryText={
              reviewsTotal > 0
                ? `Mostrando ${reviewStart}–${reviewEnd} de ${reviewsTotal} reseñas`
                : ''
            }
            className="mt-6"
          />
        </div>
      </div>
    </section>
  );
}
