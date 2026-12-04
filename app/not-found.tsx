import Link from 'next/link';
import { Brand } from '../components/ui';

export default function NotFound() {
  return <main className="workspace-login"><section className="panel">
    <Brand />
    <h1>Page not found</h1>
    <p>Check the address or return to the restaurant overview.</p>
    <Link className="btn primary" href="/overview">Open Overview</Link>
  </section></main>;
}
