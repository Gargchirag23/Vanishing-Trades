import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { review } from '../../api/index.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { formatDate, formatDuration } from '../../lib/format.js';
import { reviewAreasFor } from '../../../../shared/rules.js';
import DashShell, { Panel } from '../../components/dash/DashShell.jsx';
import SdgStamp from '../../components/ui/SdgStamp.jsx';
import Pagination from '../../components/ui/Pagination.jsx';
import { AsyncView, EmptyScene, LoadingScene } from '../../components/ui/Scenes.jsx';
import GalleryReviewTab from './review/GalleryReviewTab.jsx';
import VerifyTab from './admin/VerifyTab.jsx';
import ModerationTab from './admin/ModerationTab.jsx';
import s from '../../components/dash/Dash.module.css';

function StoryQueue() {
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(1);
  const state = useAsync(() => review.queue({ page }), [page]);
  return (
    <Panel title={t('reviewer.queue')} id="queue-title">
      <AsyncView state={state} empty={<EmptyScene art="loom" title={t('reviewer.empty')} />}>
        {(data) => (
          <>
            <ul className={s.list}>
              {data.items.map((st) => (
                <li key={st.id} className={s.row}>
                  <div className={s.rowMain}>
                    <p className={s.rowTitle} lang={st.language}>
                      <Link to={`/dashboard/reviewer/stories/${st.id}`}>{st.title}</Link>
                    </p>
                    <p className={s.rowMeta}>
                      {t('reviewer.meta', {
                        name: st.artisan?.name,
                        lang: t(`lang.name.${st.language}`),
                        date: formatDate(st.submittedAt, i18n.language),
                      })}
                      {st.durationSec ? ` — ${formatDuration(st.durationSec)}` : ''}
                    </p>
                  </div>
                  <Link
                    to={`/dashboard/reviewer/stories/${st.id}`}
                    className={s.linkBtn}
                    style={{ display: 'inline-flex', alignItems: 'center' }}
                  >
                    {t('reviewer.open')}
                    <span className="visually-hidden"> {st.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Pagination pagination={data.pagination} onPage={setPage} />
          </>
        )}
      </AsyncView>
    </Panel>
  );
}

/** One Approvals Hub; each reviewer sees only their own area, the admin sees all four. */
export default function ReviewerDashboard() {
  const { t } = useTranslation();
  const { user, status } = useAuth();
  const { area } = useParams();
  usePageTitle(t('dash.reviewerTitle'));
  if (status === 'loading') return <LoadingScene />;
  const areas = reviewAreasFor(user?.role);
  if (!areas.length) return <Navigate to="/" replace />;
  if (!areas.includes(area)) return <Navigate to={`/dashboard/reviewer/${areas[0]}`} replace />;
  return (
    <DashShell
      title={t('dash.reviewerTitle')}
      lede={t(`review.lede.${area}`)}
      aside={<SdgStamp goal={area === 'gallery' ? 8 : 11} size={78} rotate={5} caption={false} />}
      tabs={areas.map((a) => ({ to: `/dashboard/reviewer/${a}`, label: t(`review.tab.${a}`) }))}
    >
      {area === 'stories' && <StoryQueue />}
      {area === 'gallery' && <GalleryReviewTab />}
      {area === 'verification' && <VerifyTab />}
      {area === 'reports' && <ModerationTab takeDown={user.role === 'admin'} />}
    </DashShell>
  );
}
