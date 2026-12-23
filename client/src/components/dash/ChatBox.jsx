import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useForm } from '../../hooks/useForm.js';
import { schemas } from '../../../../shared/validation.js';
import { formatDate } from '../../lib/format.js';
import StampButton from '../ui/StampButton.jsx';
import s from './ChatBox.module.css';

const MAX = 1000;
const WHEN = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' };

/**
 * A chat between two people: the messages, oldest first, and a box to write in.
 * messages: [{ id, author: { id, name }, message, createdAt }]; onSend(text) returns a promise.
 */
export default function ChatBox({
  withName,
  meId,
  messages,
  typing = null,
  closedNote = null,
  onSend,
  onTyping,
}) {
  const { t, i18n } = useTranslation();
  const form = useForm({ message: '' }, { schema: schemas.message });
  const id = useId();
  const log = useRef(null);
  const text = form.values.message;
  const problem = form.errors.message || form.message;

  // Keep the newest message in view, scrolling the box and never the page.
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages.length]);

  const send = async (e) => {
    e?.preventDefault();
    if (form.submitting) return;
    const r = await form.submit((v) => onSend(v.message));
    if (r.ok) form.set('message', '');
  };
  // Enter sends; Shift + Enter, or Enter while an input method is composing a word, does not.
  const onKeyDown = (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (text.trim()) send();
  };

  return (
    <div className={s.box}>
      <div
        ref={log}
        className={s.log}
        role="log"
        aria-label={t('chat.log', { name: withName })}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard scrolling
        tabIndex={0}
      >
        {messages.length === 0 && <p className={s.empty}>{t('chat.empty')}</p>}
        {messages.map((m) => {
          const mine = m.author?.id === meId;
          return (
            <div key={m.id} className={s.message} data-mine={mine}>
              <p className={s.from}>
                {mine ? t('chat.you') : m.author?.name}
                <time dateTime={m.createdAt}>{formatDate(m.createdAt, i18n.language, WHEN)}</time>
              </p>
              <p className={s.text}>{m.message}</p>
            </div>
          );
        })}
      </div>
      <p className={s.typing} aria-live="polite">
        {typing ? t('enquiry.typing', { name: typing }) : ''}
      </p>
      {closedNote ? (
        <p className={s.closed}>{closedNote}</p>
      ) : (
        <form onSubmit={send} noValidate className={s.composer}>
          <label htmlFor={id} className={s.label}>
            {t('chat.message')}
          </label>
          <textarea
            id={id}
            rows={2}
            maxLength={MAX}
            aria-invalid={problem ? 'true' : undefined}
            aria-describedby={`${id}-help`}
            {...form.bind('message')}
            className={`field-input ${s.input}`}
            onInput={() => onTyping?.()}
            onKeyDown={onKeyDown}
          />
          <StampButton type="submit" size="sm" busy={form.submitting}>
            {t('chat.send')}
          </StampButton>
          <p id={`${id}-help`} className={s.help} aria-live="polite">
            {problem ? (
              <span className={s.error}>{problem}</span>
            ) : text.length > MAX - 200 ? (
              t('form.counter', { count: text.length, max: MAX })
            ) : (
              t('chat.enterHint')
            )}
          </p>
        </form>
      )}
    </div>
  );
}
