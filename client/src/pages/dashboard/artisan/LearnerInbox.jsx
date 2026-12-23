import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { applications } from '../../../api/index.js';
import { useAsync } from '../../../hooks/useAsync.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useQuietRefresh } from '../../../lib/realtime.js';
import { Panel } from '../../../components/dash/DashShell.jsx';
import ApplicationChat from '../../../components/dash/ApplicationChat.jsx';
import { StatusBadge } from '../../../components/ui/Badges.jsx';
import { AsyncView } from '../../../components/ui/Scenes.jsx';
import s from '../../../components/dash/Dash.module.css';

/** The artisan's chats with everyone who applied to one of their openings. */
export default function LearnerInbox() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const state = useAsync(() => applications.inbox(), []);
  const { setData } = state;
  const replace = useCallback(
    (a) => setData((list) => list?.map((x) => (x.id === a.id ? a : x))),
    [setData],
  );
  // A message in a chat that is not open: refresh quietly so its "New" mark shows.
  useQuietRefresh('application:new', () => {
    applications
      .inbox()
      .then(setData)
      .catch(() => {});
  });
  if (!user) return null;
  return (
    <Panel title={t('chat.learnersTitle')} id="learner-chats-title">
      <AsyncView state={state} empty={<p className="muted">{t('chat.learnersEmpty')}</p>}>
        {(list) => (
          <ul className={s.list}>
            {list.map((a) => (
              <li key={a.id} className={s.row}>
                <div className={s.rowMain}>
                  <p className={s.rowTitle}>{a.learner.name}</p>
                  <p className={s.rowMeta}>{a.apprenticeship?.title}</p>
                </div>
                <StatusBadge status={a.status} />
                <div className={s.wide}>
                  <ApplicationChat application={a} me={user} onChange={replace} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </AsyncView>
    </Panel>
  );
}
