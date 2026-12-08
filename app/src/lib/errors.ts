import i18n from '@/i18n';

// Maps Postgres/Supabase errors to something a person can read.
export function friendlyError(error: unknown): string {
  const e = error as { code?: string; message?: string; status?: number; context?: { status?: number } } | null;
  if (!e) return i18n.t('errors.generic');
  if (e.code === '23505') return i18n.t('errors.taken');
  if (e.code === '23514') return i18n.t('errors.invalid');
  if (e.code === '42501') return i18n.t('errors.forbidden');
  // 54000: too many in a short time (database caps); 429: the catalog functions.
  if (e.code === '54000' || e.status === 429 || e.context?.status === 429) return i18n.t('errors.rateLimited');
  if (e.message?.toLowerCase().includes('network')) return i18n.t('errors.network');
  return e.message || i18n.t('errors.generic');
}
