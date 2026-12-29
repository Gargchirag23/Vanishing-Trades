import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Dark mode turns --ink almost black, because it draws shadows and outlines. Text must use the
// colours that have a dark version (--text, --text-muted, --danger, --success, --on-ink) unless it
// sits on turmeric, which stays yellow in both modes.
const SRC = join(__dirname, '..');
const ON_TURMERIC = ['Learner.module.css .badge a']; // the link inside the turmeric badge

const rules = readdirSync(SRC, { recursive: true })
  .filter((f) => f.endsWith('.css'))
  .flatMap((f) => {
    const css = readFileSync(join(SRC, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({
      name: `${f.split(/[\\/]/).pop()} ${sel.trim().split('\n').pop().trim()}`,
      body,
    }));
  });

describe('dark mode text colours', () => {
  it('never paints text with a colour that has no dark version', () => {
    const bad = rules
      .filter((r) =>
        /(^|[;\s])(color|--fg):\s*var\(--(ink|ink-soft|madder-deep|leaf-deep)\)/.test(r.body),
      )
      .filter((r) => !/background:\s*var\(--turmeric\)/.test(r.body))
      .filter((r) => !ON_TURMERIC.includes(r.name));
    expect(bad.map((r) => r.name)).toEqual([]);
  });

  it('uses --on-ink, not --paper, for text on an ink background', () => {
    const bad = rules.filter(
      (r) =>
        /background:\s*var\(--ink\)/.test(r.body) &&
        /(^|[;\s])color:\s*var\(--paper\)/.test(r.body),
    );
    expect(bad.map((r) => r.name)).toEqual([]);
  });
});
