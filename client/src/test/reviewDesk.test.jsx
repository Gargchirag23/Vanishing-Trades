import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { Route, Routes } from 'react-router-dom';
import ReviewerDashboard from '../pages/dashboard/ReviewerDashboard.jsx';
import ArtisanDashboard from '../pages/dashboard/ArtisanDashboard.jsx';
import { homeFor } from '../context/AuthContext.jsx';
import { auth, crafts, review } from '../api/index.js';
import AuditTab from '../pages/dashboard/admin/AuditTab.jsx';
import WorksTab from '../pages/dashboard/artisan/WorksTab.jsx';
import { renderApp, signInAs } from './utils.jsx';

const AXE = { rules: { 'color-contrast': { enabled: false } } };

const desk = (route) =>
  renderApp({
    route,
    ui: (
      <Routes>
        <Route path="/dashboard/reviewer/:area?" element={<ReviewerDashboard />} />
      </Routes>
    ),
  });

async function addPendingPiece(title) {
  await signInAs('artisan');
  await crafts.create({
    title: { en: title },
    craftType: 'channapatna',
    description: { en: 'A turned stand for glass bangles.' },
    materials: ['aale wood'],
    priceMin: 400,
    priceMax: 600,
  });
  await auth.logout();
}

const tabNames = () =>
  within(screen.getByRole('navigation', { name: 'Workbench sections' }))
    .getAllByRole('link')
    .map((a) => a.textContent);

describe('Approvals Hub', () => {
  it('sends each reviewer to their own area after sign-in', () => {
    expect(homeFor('story-reviewer')).toBe('/dashboard/reviewer/stories');
    expect(homeFor('gallery-reviewer')).toBe('/dashboard/reviewer/gallery');
    expect(homeFor('verification-reviewer')).toBe('/dashboard/reviewer/verification');
    expect(homeFor('report-reviewer')).toBe('/dashboard/reviewer/reports');
    expect(homeFor('admin')).toBe('/admin');
  });

  it('shows a reviewer only the tab for their own area', async () => {
    await signInAs('report-reviewer');
    await desk('/dashboard/reviewer/reports');
    expect(await screen.findByRole('heading', { name: 'Reports from users' })).toBeInTheDocument();
    expect(tabNames()).toEqual(['Reports']);
    expect(screen.queryByRole('heading', { name: 'Take down a story or piece' })).toBeNull();
  });

  it('sends a reviewer who opens another area back to their own', async () => {
    await signInAs('report-reviewer');
    await desk('/dashboard/reviewer/gallery');
    expect(await screen.findByRole('heading', { name: 'Reports from users' })).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/dashboard/reviewer/reports');
  });

  it('shows the admin all four areas', async () => {
    await signInAs('admin');
    await desk('/dashboard/reviewer/stories');
    await screen.findByRole('heading', { name: 'Waiting for review' });
    expect(tabNames()).toEqual(['Stories', 'Gallery', 'Verification', 'Reports']);
  });

  it('lets the gallery reviewer approve a new piece, which then leaves the queue', async () => {
    const user = userEvent.setup();
    await addPendingPiece('Lac bangle stand');
    await signInAs('gallery-reviewer');
    const { container } = await desk('/dashboard/reviewer/gallery');
    expect((await screen.findAllByText('Lac bangle stand')).length).toBeGreaterThan(0);
    expect(await axe(container, AXE)).toHaveNoViolations();
    await user.click(screen.getByRole('button', { name: 'Approve Lac bangle stand' }));
    expect(
      await screen.findByText('“Lac bangle stand” is now in the gallery.'),
    ).toBeInTheDocument();
    expect(await screen.findByText('No pieces are waiting for review.')).toBeInTheDocument();
  });

  it('makes the gallery reviewer write a note before sending a piece back', async () => {
    const user = userEvent.setup();
    await addPendingPiece('Lac bangle stand');
    await signInAs('gallery-reviewer');
    await desk('/dashboard/reviewer/gallery');
    await user.click(await screen.findByRole('button', { name: 'Send back Lac bangle stand' }));
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    await user.type(screen.getByLabelText('Note for the artisan'), 'Please add a photo.');
    await user.click(send);
    expect(
      await screen.findByText('“Lac bangle stand” was sent back to the artisan.'),
    ).toBeInTheDocument();
  });
});

describe('audit log', () => {
  it('describes gallery decisions in words for the admin', async () => {
    await addPendingPiece('Lac bangle stand');
    await signInAs('gallery-reviewer');
    const queue = await review.galleryQueue();
    await review.approvePiece(queue.items[0].id);
    await auth.logout();
    await signInAs('admin');
    await renderApp({ ui: <AuditTab /> });
    expect(
      await screen.findByText('Approved the piece Lac bangle stand for the gallery'),
    ).toBeInTheDocument();
  });
});

describe('artisan pieces', () => {
  it('tells the artisan a new piece waits for a reviewer', async () => {
    const user = userEvent.setup();
    await signInAs('artisan');
    await renderApp({ ui: <WorksTab craftType="channapatna" /> });
    await user.click(await screen.findByRole('button', { name: 'List a piece' }));
    await user.type(screen.getByLabelText(/Name in English/), 'Lac bangle stand');
    await user.type(screen.getByLabelText(/Description/), 'A turned stand for glass bangles.');
    await user.click(screen.getByRole('button', { name: 'List this piece' }));
    expect(
      await screen.findByText(
        'Piece sent for review. It appears in the gallery once a reviewer approves it.',
      ),
    ).toBeInTheDocument();
  });

  it('shows a new piece as waiting for review', async () => {
    await addPendingPiece('Lac bangle stand');
    await signInAs('artisan');
    await renderApp({
      route: '/dashboard/artisan/works',
      ui: (
        <Routes>
          <Route path="/dashboard/artisan/:tab" element={<ArtisanDashboard />} />
        </Routes>
      ),
    });
    const row = (await screen.findAllByText('Lac bangle stand'))[0].closest('li');
    expect(within(row).getByText('Waiting for review')).toBeInTheDocument();
  });
});
