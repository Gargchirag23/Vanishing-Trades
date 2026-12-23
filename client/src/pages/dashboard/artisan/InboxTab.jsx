import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuietRefresh } from '../../../lib/realtime.js';
import { enquiries } from '../../../api/index.js';
import { useAsync } from '../../../hooks/useAsync.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { Panel } from '../../../components/dash/DashShell.jsx';
import EnquiryThread from '../../../components/dash/EnquiryThread.jsx';
import { AsyncView, EmptyScene, LoadingScene } from '../../../components/ui/Scenes.jsx';
import s from '../../../components/dash/Dash.module.css';

const load = () => enquiries.list({ limit: 50 });

/** Chats between buyers and artisans: the artisan's inbox and the buyer's list. */
export default function InboxTab({ title }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const state = useAsync(load, []);
  const { setData } = state;
  const replace = useCallback(
    (e) => setData((page) => ({ ...page, items: page.items.map((x) => (x.id === e.id ? e : x)) })),
    [setData],
  );
  // A message in a chat that is not open: refresh quietly so its "New" mark shows. A slow
  // answer must not hide a reply that was added after it was asked for.
  useQuietRefresh('enquiry:new', () => {
    load()
      .then((next) =>
        setData((now) => ({
          ...next,
          items: next.items.map((e) => {
            const shown = now?.items.find((x) => x.id === e.id);
            return shown && shown.replies.length > e.replies.length ? shown : e;
          }),
        })),
      )
      .catch(() => {});
  });
  if (!user) return <LoadingScene />;
  return (
    <Panel title={title || t('inbox.title')} id="inbox-title">
      <AsyncView
        state={state}
        empty={
          <EmptyScene
            art="spinning"
            title={user.role === 'buyer' ? t('inbox.emptyBuyer') : t('inbox.empty')}
          />
        }
      >
        {(page) => (
          <ul className={s.list}>
            {page.items.map((e) => (
              <EnquiryThread key={e.id} enquiry={e} me={user} onChange={replace} />
            ))}
          </ul>
        )}
      </AsyncView>
    </Panel>
  );
}
