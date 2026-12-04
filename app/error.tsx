'use client';

import Link from 'next/link';
import { Brand } from '../components/ui';

export default function WorkspaceError({ reset }: { reset: () => void }) {
  return <main className="workspace-login"><section className="panel">
    <Brand />
    <h1>Couldn’t open this page</h1>
    <p>Try again or return to the restaurant overview.</p>
    <div className="row">
      <button type="button" className="btn primary" onClick={reset}>Try again</button>
      <Link className="btn secondary" href="/overview">Open Overview</Link>
    </div>
  </section></main>;
}
