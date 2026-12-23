import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { applications, mediaUrl } from '../../api/index.js';
import { useAsync } from '../../hooks/useAsync.js';
import { useForm } from '../../hooks/useForm.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { schemas } from '../../../../shared/validation.js';
import { formatDate } from '../../lib/format.js';
import { useQuietRefresh } from '../../lib/realtime.js';
import DashShell, { Panel } from '../../components/dash/DashShell.jsx';
import ApplicationChat from '../../components/dash/ApplicationChat.jsx';
import ImageUpload from '../../components/dash/ImageUpload.jsx';
import CourseReviews from '../../components/reviews/CourseReviews.jsx';
import { FormErrors, FormField } from '../../components/ui/Form.jsx';
import StampButton from '../../components/ui/StampButton.jsx';
import { StatusBadge } from '../../components/ui/Badges.jsx';
import { AsyncView, EmptyScene } from '../../components/ui/Scenes.jsx';
import s from '../../components/dash/Dash.module.css';
import L from './Learner.module.css';

function Roadmap({ app, onChange }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const editable = app.status === 'accepted';
  const toggle = async (step) => {
    setBusy(step.id);
    try {
      onChange(await applications.setStep(app.id, step.id, !step.done));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  };
  const done = app.roadmap.filter((x) => x.done).length;
  return (
    <div>
      <h3 className={L.h3}>{t('learner.roadmap', { done, total: app.roadmap.length })}</h3>
      <ol className={L.roadmap}>
        {app.roadmap.map((step) => (
          <li key={step.id} data-done={step.done}>
            <label className={L.step}>
              <input
                type="checkbox"
                checked={step.done}
                disabled={!editable || busy === step.id}
                onChange={() => toggle(step)}
              />
              <span>
                <strong>{t(`roadmap.${step.key}`)}</strong>
                <span className={L.stepHint}>
                  {step.done
                    ? t('learner.doneOn', { date: formatDate(step.doneAt, i18n.language) })
                    : t(`roadmapHint.${step.key}`)}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Progress({ app }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const state = useAsync(() => applications.progress(app.id), [app.id]);
  const form = useForm({ note: '', photoUrl: null }, { schema: schemas.progress });
  const add = async (e) => {
    e.preventDefault();
    const r = await form.submit((v) => applications.addProgress(app.id, v));
    if (r.ok) {
      state.setData((list) => [...(list || []), r.result]);
      form.setValues({ note: '', photoUrl: null });
      toast.success(t('learner.logged'));
    }
  };
  return (
    <div>
      <h3 className={L.h3}>{t('learner.progress')}</h3>
      <AsyncView state={state} empty={<p className="muted">{t('learner.noProgress')}</p>}>
        {(list) => (
          <ol className={L.log}>
            {list.map((p) => (
              <li key={p.id}>
                <p className={L.logDate}>{formatDate(p.createdAt, i18n.language)}</p>
                <p>{p.note}</p>
                {p.photoUrl && (
                  <img
                    src={mediaUrl(p.photoUrl)}
                    alt={t('learner.photoAlt')}
                    className={s.preview}
                  />
                )}
              </li>
            ))}
          </ol>
        )}
      </AsyncView>
      {app.status === 'accepted' && (
        <form onSubmit={add} noValidate className={L.logForm}>
          <FormErrors message={form.message} />
          <FormField
            label={t('learner.note')}
            error={form.errors.note}
            count={form.values.note.length}
            max={1000}
            required
          >
            <textarea rows={3} {...form.bind('note')} />
          </FormField>
          <ImageUpload
            label={t('learner.photo')}
            value={form.values.photoUrl}
            onChange={(url) => form.set('photoUrl', url)}
            error={form.errors.photoUrl}
          />
          <StampButton type="submit" size="sm" busy={form.submitting}>
            {t('learner.addEntry')}
          </StampButton>
        </form>
      )}
    </div>
  );
}

export default function LearnerDashboard() {
  const { t, i18n } = useTranslation();
  usePageTitle(t('dash.learnerTitle'));
  const { user } = useAuth();
  const state = useAsync(() => applications.mine(), []);
  const replace = (a) => state.setData((list) => list.map((x) => (x.id === a.id ? a : x)));
  useQuietRefresh('application:new', () => {
    applications
      .mine()
      .then(state.setData)
      .catch(() => {});
  });
  return (
    <DashShell title={t('dash.learnerTitle')} lede={t('dash.learnerLede')}>
      <AsyncView
        state={state}
        empty={
          <EmptyScene
            art="spinning"
            title={t('learner.empty')}
            action={<StampButton to="/apprenticeships">{t('learner.browse')}</StampButton>}
          />
        }
      >
        {(list) =>
          list.map((app) => (
            <Panel
              key={app.id}
              id={`app-${app.id}`}
              title={app.apprenticeship?.title}
              actions={<StatusBadge status={app.status} />}
            >
              <p className="muted">
                {t('learner.with', { name: app.apprenticeship?.artisanName })} —{' '}
                {t('learner.appliedOn', { date: formatDate(app.createdAt, i18n.language) })}
              </p>
              {app.status === 'completed' && app.certificateCode && (
                <div className={L.badge}>
                  <div>
                    <p className={L.badgeTitle}>{t('learner.completed')}</p>
                    <Link to={`/verify/${app.certificateCode}`}>
                      {t('learner.viewCert', { code: app.certificateCode })}
                    </Link>
                  </div>
                </div>
              )}
              {['applied', 'shortlisted'].includes(app.status) && (
                <p>{t(`learner.status.${app.status}`)}</p>
              )}
              {app.status === 'rejected' && <p>{t('learner.status.rejected')}</p>}
              {user && (
                <div className={L.after}>
                  <ApplicationChat application={app} me={user} onChange={replace} />
                  <CourseReviews application={app} me={user} onChange={replace} />
                </div>
              )}
              {['accepted', 'completed'].includes(app.status) && (
                <div className={L.split}>
                  <Roadmap app={app} onChange={replace} />
                  <Progress app={app} />
                </div>
              )}
            </Panel>
          ))
        }
      </AsyncView>
    </DashShell>
  );
}
