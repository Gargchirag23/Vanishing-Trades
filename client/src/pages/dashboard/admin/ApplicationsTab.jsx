import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { admin } from '../../../api/index.js';
import { useAsync } from '../../../hooks/useAsync.js';
import { formatDate } from '../../../lib/format.js';
import { APPLICATION_STATUSES } from '../../../../../shared/constants.js';
import { Panel } from '../../../components/dash/DashShell.jsx';
import { SearchBox, SelectFilter } from '../../../components/Filters.jsx';
import Pagination from '../../../components/ui/Pagination.jsx';
import { StatusBadge } from '../../../components/ui/Badges.jsx';
import { AsyncView, EmptyScene } from '../../../components/ui/Scenes.jsx';
import A from './Admin.module.css';

/** Read-only list of every course application: who applied, for which course, and where it stands. */
export default function ApplicationsTab() {
  const { t, i18n } = useTranslation();
  const [f, setF] = useState({ q: '', status: '', page: 1 });
  const state = useAsync(() => admin.applications(f), [f.q, f.status, f.page]);
  return (
    <Panel title={t('admin.applicationsTitle')} id="applications-title">
      <div className={A.filters}>
        <SearchBox
          value={f.q}
          onSearch={(q) => setF({ ...f, q, page: 1 })}
          label={t('admin.searchApplications')}
        />
        <SelectFilter
          label={t('admin.state')}
          value={f.status}
          allLabel={t('admin.allStatuses')}
          onChange={(status) => setF({ ...f, status, page: 1 })}
          options={APPLICATION_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) }))}
        />
      </div>
      <AsyncView
        state={state}
        empty={<EmptyScene art="emptyLoom" title={t('admin.noApplications')} />}
      >
        {(page) => (
          <>
            <div className="table-wrap">
              <table className="ledger">
                <caption className="visually-hidden">{t('admin.applicationsTitle')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('admin.learner')}</th>
                    <th scope="col">{t('admin.course')}</th>
                    <th scope="col">{t('admin.runBy')}</th>
                    <th scope="col">{t('admin.state')}</th>
                    <th scope="col">{t('admin.appliedOn')}</th>
                  </tr>
                </thead>
                <tbody>
                  {page.items.map((a) => (
                    <tr key={a.id}>
                      <th scope="row">{a.learner.name}</th>
                      <td>{a.apprenticeship?.title ?? '—'}</td>
                      <td>{a.apprenticeship?.artisanName || '—'}</td>
                      <td>
                        <StatusBadge status={a.status} />
                      </td>
                      <td>
                        {formatDate(a.createdAt, i18n.language, {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination pagination={page.pagination} onPage={(p) => setF({ ...f, page: p })} />
          </>
        )}
      </AsyncView>
    </Panel>
  );
}
