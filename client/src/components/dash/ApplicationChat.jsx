import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { applications } from '../../api/index.js';
import { announceRead, sendTyping, useChatRoom, usePolling } from '../../lib/realtime.js';
import { useTyping } from '../../hooks/useTyping.js';
import { ErrorScene, LoadingScene } from '../ui/Scenes.jsx';
import ChatBox from './ChatBox.jsx';
import d from './Dash.module.css';
import e from './EnquiryThread.module.css';

/**
 * The learner-artisan chat of one application, behind a button. `onChange` receives the
 * application with its message count and unread mark kept up to date.
 */
export default function ApplicationChat({ application, me, onChange }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [chat, setChat] = useState(null);
  const [error, setError] = useState(null);
  const { typing, setTyping } = useTyping();
  const { id } = application;
  const withName =
    me.role === 'learner' ? application.apprenticeship?.artisanName : application.learner.name;

  const latest = useRef({ application, onChange });
  latest.current = { application, onChange };
  const show = useCallback((next) => {
    // A slow answer must not hide a message that arrived after it was asked for.
    setChat((now) => (now && next.messages.length < now.messages.length ? now : next));
    const { application: app, onChange: tell } = latest.current;
    const count = next.messages.length;
    if (count > app.messagesCount || (count === app.messagesCount && next.unread !== app.unread))
      tell({ ...app, messagesCount: count, unread: next.unread });
  }, []);
  const load = useCallback(async () => {
    try {
      let next = await applications.messages(id);
      if (next.unread) {
        next = await applications.markMessagesRead(id);
        announceRead();
      }
      setError(null);
      show(next);
    } catch (err) {
      setError(err);
    }
  }, [id, show]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);
  useChatRoom('application', id, open, {
    onMessage: () => {
      setTyping(null);
      load();
    },
    onTyping: setTyping,
  });
  usePolling(load, open, 8000);

  if (application.status === 'rejected' && !application.messagesCount) return null;
  return (
    <div>
      <button
        type="button"
        className={e.toggle}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? t('chat.close') : t('chat.open', { name: withName })}
        {!open && application.messagesCount > 0 && ` (${application.messagesCount})`}
      </button>{' '}
      {application.unread && !open && <span className={e.newBadge}>{t('enquiry.new')}</span>}
      {open && (
        <div className={d.chat}>
          {chat ? (
            <ChatBox
              withName={withName}
              meId={me.id}
              messages={chat.messages}
              typing={typing}
              closedNote={chat.canWrite ? null : t('chat.declined')}
              onSend={async (text) => show(await applications.sendMessage(id, text))}
              onTyping={() => sendTyping('application', id)}
            />
          ) : error ? (
            <ErrorScene error={error} onRetry={load} />
          ) : (
            <LoadingScene />
          )}
        </div>
      )}
    </div>
  );
}
