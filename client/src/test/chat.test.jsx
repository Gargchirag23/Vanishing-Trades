import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { Route, Routes } from 'react-router-dom';
import { applications, artisans, auth, enquiries } from '../api/index.js';
import ApprenticeshipDetail from '../pages/ApprenticeshipDetail.jsx';
import ArtisanProfile from '../pages/ArtisanProfile.jsx';
import ArtisanDashboard from '../pages/dashboard/ArtisanDashboard.jsx';
import LearnerDashboard from '../pages/dashboard/LearnerDashboard.jsx';
import InboxTab from '../pages/dashboard/artisan/InboxTab.jsx';
import OpeningsTab from '../pages/dashboard/artisan/OpeningsTab.jsx';
import { oid } from '../../../shared/seed.js';
import { renderApp, signInAs } from './utils.jsx';

const AXE = { rules: { 'color-contrast': { enabled: false } } };
const ARTISAN = oid('a2', 1);
const COURSE = oid('a6', 1);
const APPLICATION = oid('a7', 1); // Meera, finished, not yet reviewed by them

const switchTo = async (role) => {
  await auth.logout();
  await signInAs(role);
};
const newEnquiry = (subject) =>
  enquiries.create({
    artisanId: ARTISAN,
    craftId: oid('a3', 1),
    subject,
    message: 'Can you make forty tops?',
  });
const rowOf = async (text) => (await screen.findByText(text)).closest('li');

describe('chat between a buyer and an artisan', () => {
  it('sends with Enter, keeps a new line with Shift+Enter, and shows both sides', async () => {
    const user = userEvent.setup();
    await signInAs('buyer');
    await newEnquiry('Tops for a fair');
    await switchTo('artisan');
    const { container } = await renderApp({ ui: <InboxTab /> });
    const row = await rowOf('Tops for a fair');
    await user.click(within(row).getByRole('button', { name: 'Chat with Ananya Rao (1)' }));
    const log = within(row).getByRole('log', { name: 'Chat with Ananya Rao' });
    expect(within(log).getByText('Can you make forty tops?')).toBeInTheDocument();

    const box = within(row).getByRole('textbox', { name: 'Message' });
    await user.type(box, 'Yes.{Shift>}{Enter}{/Shift}In two weeks.');
    expect(box).toHaveValue('Yes.\nIn two weeks.');
    await user.keyboard('{Enter}');
    expect(await within(log).findByText(/Yes\.\s+In two weeks\./)).toBeInTheDocument();
    expect(within(log).getByText('You')).toBeInTheDocument();
    await waitFor(() => expect(box).toHaveValue(''));
    expect(await axe(container, AXE)).toHaveNoViolations();
  });

  it('sends nothing when the box is empty', async () => {
    const user = userEvent.setup();
    await signInAs('buyer');
    const e = await newEnquiry('Quiet letter');
    await renderApp({ ui: <InboxTab /> });
    const row = await rowOf('Quiet letter');
    await user.click(within(row).getByRole('button', { name: /^Chat with/ }));
    await user.type(within(row).getByRole('textbox', { name: 'Message' }), '   {Enter}');
    expect((await enquiries.getOne(e.id)).replies).toHaveLength(0);
  });
});

describe('chat between a learner and an artisan', () => {
  it('carries a question to the artisan, marked new and counted, and the answer back', async () => {
    const user = userEvent.setup();
    await signInAs('learner');
    const first = await renderApp({ ui: <LearnerDashboard /> });
    const [toggle] = await screen.findAllByRole('button', { name: /^Chat with Kempamma/ });
    await user.click(toggle);
    await user.type(await screen.findByRole('textbox', { name: 'Message' }), 'May I visit?{Enter}');
    expect(await screen.findByText('May I visit?')).toBeInTheDocument();
    first.unmount();

    await switchTo('artisan');
    const before = (await applications.inbox()).filter((a) => a.unread);
    expect(before).toHaveLength(1);
    const { container } = await renderApp({
      route: '/dashboard/artisan/enquiries',
      ui: (
        <Routes>
          <Route path="/dashboard/artisan/:tab" element={<ArtisanDashboard />} />
        </Routes>
      ),
    });
    const panel = await screen.findByRole('region', { name: 'Learners' });
    const row = (await within(panel).findAllByRole('listitem'))[0];
    expect(within(row).getByText('New')).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: /^Chat with Meera Hegde/ }));
    expect(await within(row).findByText('May I visit?')).toBeInTheDocument();
    await user.type(within(row).getByRole('textbox', { name: 'Message' }), 'Come on Friday.');
    await user.click(within(row).getByRole('button', { name: 'Send' }));
    expect(await within(row).findByText('Come on Friday.')).toBeInTheDocument();
    await waitFor(() => expect(within(row).queryByText('New')).toBeNull());
    expect(await axe(container, AXE)).toHaveNoViolations();

    const thread = await applications.messages(before[0].id);
    expect(thread.messages.map((m) => m.message)).toEqual(['May I visit?', 'Come on Friday.']);
  });
});

describe('reviews after a sale', () => {
  it('opens once the artisan marks the piece sold, and appears on their page', async () => {
    const user = userEvent.setup();
    await signInAs('buyer');
    await newEnquiry('A sold horse');
    await switchTo('artisan');
    const inbox = await renderApp({ ui: <InboxTab /> });
    let row = await rowOf('A sold horse');
    await user.click(within(row).getByRole('button', { name: /^Chat with/ }));
    expect(within(row).queryByRole('radio')).toBeNull();
    await user.click(within(row).getByRole('button', { name: 'Mark as sold' }));
    expect(await within(row).findByText(/^Sold on/)).toBeInTheDocument();
    inbox.unmount();

    await switchTo('buyer');
    const mine = await renderApp({ ui: <InboxTab /> });
    row = await rowOf('A sold horse');
    await user.click(within(row).getByRole('button', { name: /^Chat with/ }));
    // No stars chosen yet: say so, save nothing.
    await user.click(within(row).getByRole('button', { name: 'Send review' }));
    expect(await within(row).findByText('This is needed.')).toBeInTheDocument();
    await user.click(within(row).getByRole('radio', { name: '4 out of 5' }));
    await user.type(within(row).getByRole('textbox', { name: /A few words/ }), 'Smooth edges.');
    expect(await axe(mine.container, AXE)).toHaveNoViolations();
    await user.click(within(row).getByRole('button', { name: 'Send review' }));
    expect(await within(row).findByText('Your review')).toBeInTheDocument();
    expect(within(row).queryByRole('radio')).toBeNull();
    mine.unmount();

    const { container } = await renderApp({
      route: `/artisans/${ARTISAN}`,
      ui: (
        <Routes>
          <Route path="/artisans/:id" element={<ArtisanProfile />} />
        </Routes>
      ),
    });
    const reviews = await screen.findByRole('region', { name: 'Reviews' });
    expect(within(reviews).getByText('Smooth edges.')).toBeInTheDocument();
    expect(within(reviews).getByText('Bought: Small rocking horse')).toBeInTheDocument();
    expect((await artisans.getOne(ARTISAN)).rating).toEqual({ average: 4, count: 1 });
    expect(await axe(container, AXE)).toHaveNoViolations();
  });
});

describe('after a course', () => {
  it('lets the learner see their score and review the course', async () => {
    const user = userEvent.setup();
    await signInAs('learner');
    const dash = await renderApp({ ui: <LearnerDashboard /> });
    expect(await screen.findByText('Your score from Kempamma')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '5 out of 5' }));
    await user.type(screen.getByRole('textbox', { name: /A few words/ }), 'Patient teaching.');
    await user.click(screen.getByRole('button', { name: 'Send review' }));
    expect(await screen.findByText('Your review')).toBeInTheDocument();
    dash.unmount();

    await renderApp({
      route: `/apprenticeships/${COURSE}`,
      ui: (
        <Routes>
          <Route path="/apprenticeships/:id" element={<ApprenticeshipDetail />} />
        </Routes>
      ),
    });
    const reviews = await screen.findByRole('region', { name: 'Reviews' });
    expect(within(reviews).getByText('Patient teaching.')).toBeInTheDocument();
    // What the artisan wrote about the learner stays private.
    expect(within(reviews).queryByText(/never hurried the lac/)).toBeNull();
  });

  it('lets the artisan score a learner who has finished', async () => {
    const user = userEvent.setup();
    await signInAs('artisan');
    const todo = (await applications.inbox()).find((a) => a.id !== APPLICATION);
    if (todo.status !== 'accepted') await applications.setStatus(todo.id, 'accepted');
    await applications.complete(todo.id);
    await renderApp({ ui: <OpeningsTab craftType="toys" /> });
    const opening = await rowOf(todo.apprenticeship.title);
    const outer = opening.closest('ul').closest('section');
    await user.click(
      within(opening.closest('li')).getByRole('button', { name: 'Show applicants' }),
    );
    const form = (
      await within(outer).findByRole('heading', { name: `How did ${todo.learner.name} do?` })
    ).closest('form');
    for (const [mark, n] of [
      ['Technique', 5],
      ['Effort', 4],
      ['Reliability', 4],
    ])
      await user.click(
        within(within(form).getByRole('group', { name: new RegExp(`^${mark}`) })).getByRole(
          'radio',
          { name: `${n} out of 5` },
        ),
      );
    await user.click(within(form).getByRole('button', { name: 'Save score' }));
    expect(await screen.findByText(`Your score for ${todo.learner.name}`)).toBeInTheDocument();
    const after = (await applications.inbox()).find((a) => a.id === todo.id);
    expect(after.score.rating).toBe(4.3);
  });
});
