import { useTranslation } from 'react-i18next';
import { applications } from '../../api/index.js';
import { useToast } from '../../context/ToastContext.jsx';
import { ReviewCard, ReviewForm, ScoreForm } from './Reviews.jsx';
import s from './Reviews.module.css';

/** After a completed course: the learner reviews it, the artisan scores the learner. */
export default function CourseReviews({ application: a, me, onChange }) {
  const { t } = useTranslation();
  const toast = useToast();
  if (a.status !== 'completed') return null;
  const learner = me.role === 'learner';
  const artisanName = a.apprenticeship?.artisanName;
  const save = (call, done) => async (values) => {
    onChange(await call(a.id, values));
    toast.success(done);
  };
  return (
    <div className={s.pair}>
      {a.score ? (
        <ReviewCard
          review={a.score}
          title={
            learner
              ? t('score.from', { name: artisanName })
              : t('score.yours', { name: a.learner.name })
          }
        />
      ) : (
        !learner && (
          <ScoreForm name={a.learner.name} onSend={save(applications.score, t('score.sent'))} />
        )
      )}
      {a.review ? (
        <ReviewCard
          review={a.review}
          title={learner ? t('feedback.yours') : t('feedback.from', { name: a.learner.name })}
        />
      ) : (
        learner && (
          <ReviewForm
            title={t('feedback.aboutCourse', { name: artisanName })}
            note={t('feedback.publicNote')}
            onSend={save(applications.review, t('feedback.sent'))}
          />
        )
      )}
    </div>
  );
}
