import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { enquiries } from '../../api/index.js';
import { useToast } from '../../context/ToastContext.jsx';
import { formatDate } from '../../lib/format.js';
import StampButton from '../ui/StampButton.jsx';
import { ReviewCard, ReviewForm } from './Reviews.jsx';
import s from './Reviews.module.css';

/**
 * Below a buyer-artisan chat: the artisan marks the piece as sold, which lets both sides
 * review each other once.
 */
export default function SaleReviews({ enquiry: e, me, onChange }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const artisan = me.role === 'artisan';
  const mine = artisan ? e.reviews.artisan : e.reviews.buyer;
  const theirs = artisan ? e.reviews.buyer : e.reviews.artisan;
  const other = artisan ? e.buyer?.name : e.artisan?.name;

  const setSold = async (sold) => {
    setBusy(true);
    try {
      onChange(await enquiries.setSold(e.id, sold));
      toast.success(sold ? t('sale.soldToast') : t('sale.undoneToast'));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!e.soldAt)
    return artisan ? (
      <div className={s.pair}>
        <p className={s.note}>{t('sale.hint')}</p>
        <div>
          <StampButton size="sm" variant="leaf" busy={busy} onClick={() => setSold(true)}>
            {t('sale.mark')}
          </StampButton>
        </div>
      </div>
    ) : null;
  return (
    <div className={s.pair}>
      <div className={s.meta}>
        <strong>{t('sale.soldOn', { date: formatDate(e.soldAt, i18n.language) })}</strong>
        {artisan && !mine && !theirs && (
          <StampButton size="sm" variant="ghost" busy={busy} onClick={() => setSold(false)}>
            {t('sale.undo')}
          </StampButton>
        )}
      </div>
      {theirs && <ReviewCard review={theirs} title={t('feedback.from', { name: other })} />}
      {mine ? (
        <ReviewCard review={mine} title={t('feedback.yours')} />
      ) : (
        <ReviewForm
          title={t(artisan ? 'feedback.aboutBuyer' : 'feedback.aboutArtisan', { name: other })}
          note={artisan ? t('feedback.buyerNote', { name: other }) : t('feedback.publicNote')}
          onSend={async (v) => {
            onChange(await enquiries.review(e.id, v));
            toast.success(t('feedback.sent'));
          }}
        />
      )}
    </div>
  );
}
