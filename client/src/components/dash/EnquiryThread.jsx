import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { enquiries } from '../../api/index.js';
import { useToast } from '../../context/ToastContext.jsx';
import { useTyping } from '../../hooks/useTyping.js';
import { localize } from '../../i18n/index.js';
import { formatDate } from '../../lib/format.js';
import { announceRead, sendTyping, useChatRoom, usePolling } from '../../lib/realtime.js';
import { StatusBadge } from '../ui/Badges.jsx';
import StampButton from '../ui/StampButton.jsx';
import { RatingLine } from '../ui/Stars.jsx';
import SaleReviews from '../reviews/SaleReviews.jsx';
import ChatBox from './ChatBox.jsx';
import s from './EnquiryThread.module.css';

/** One enquiry as a chat, with close/reopen, sale and reviews. `me` is the signed-in user. */
export default function EnquiryThread({ enquiry, me, onChange }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const { typing, setTyping } = useTyping();
  const counterpart = me.role === 'buyer' ? enquiry.artisan?.name : enquiry.buyer?.name;
  const closed = enquiry.status === 'closed';
  // The letter that started it is the first message of the chat.
  const messages = [
    {
      id: enquiry.id,
      author: enquiry.buyer,
      message: enquiry.message,
      createdAt: enquiry.createdAt,
    },
    ...enquiry.replies,
  ];

  // Opening an unread chat, or getting a message while it is open, marks it read.
  useEffect(() => {
    if (!open || !enquiry.unread) return;
    enquiries
      .markRead(enquiry.id)
      .then((e) => {
        onChange(e);
        announceRead();
      })
      .catch(() => {});
  }, [open, enquiry.unread, enquiry.id, onChange]);

  useChatRoom('enquiry', enquiry.id, open, {
    onMessage: ({ enquiry: updated }) => {
      setTyping(null);
      onChange(updated);
      enquiries.markRead(enquiry.id).catch(() => {});
    },
    onTyping: setTyping,
  });
  usePolling(
    () =>
      enquiries
        .getOne(enquiry.id)
        .then((e) => e.replies.length >= enquiry.replies.length && onChange(e))
        .catch(() => {}),
    open,
    8000,
  );

  const setStatus = async (status) => {
    try {
      onChange(await enquiries.setStatus(enquiry.id, status));
      toast.success(status === 'closed' ? t('enquiry.closedToast') : t('enquiry.reopenedToast'));
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <li className={s.item}>
      <div className={s.summary}>
        <div className={s.main}>
          <p className={s.subject}>{enquiry.subject}</p>
          <p className={s.meta}>
            {me.role === 'buyer'
              ? t('enquiry.toName', { name: counterpart })
              : t('enquiry.fromName', { name: counterpart })}
            {enquiry.craft ? ` — ${localize(enquiry.craft.title, i18n.language)}` : ''}
            {' — '}
            {formatDate(enquiry.updatedAt, i18n.language)}
          </p>
          {me.role === 'artisan' && (
            <RatingLine rating={enquiry.buyerRating} label={t('feedback.asBuyer')} />
          )}
        </div>
        {enquiry.unread && <span className={s.newBadge}>{t('enquiry.new')}</span>}
        <StatusBadge status={enquiry.status} />
        <button
          type="button"
          className={s.toggle}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? t('chat.close') : `${t('chat.open', { name: counterpart })} (${messages.length})`}
        </button>
      </div>
      {open && (
        <div className={s.thread}>
          <ChatBox
            withName={counterpart}
            meId={me.id}
            messages={messages}
            typing={typing}
            closedNote={closed ? t('chat.closed') : null}
            onSend={async (text) => onChange(await enquiries.reply(enquiry.id, text))}
            onTyping={() => sendTyping('enquiry', enquiry.id)}
          />
          <SaleReviews enquiry={enquiry} me={me} onChange={onChange} />
          <div className={s.statusRow}>
            <StampButton
              variant="ghost"
              size="sm"
              onClick={() => setStatus(closed ? 'open' : 'closed')}
            >
              {closed ? t('enquiry.reopen') : t('enquiry.close')}
            </StampButton>
          </div>
        </div>
      )}
    </li>
  );
}
