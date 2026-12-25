import Link from 'next/link';
import styles from './public.module.css';

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <div className={styles.shell}>
    <a href="#public-content" className={styles.skip}>Skip to content</a>
    <header className={styles.header}>
      <Link href="/home" className={styles.wordmark}><img src="/icons/heart-mark.svg" alt="" width={40} height={40} />Sweet Rascal</Link>
      <nav className={styles.nav} aria-label="Public navigation">
        <Link href="/home">About the CRM</Link><Link href="/privacy">Privacy Policy</Link><Link href="/overview" prefetch={false}>Staff sign in</Link>
      </nav>
    </header>
    <main id="public-content" className={styles.main}>{children}</main>
    <footer className={styles.footer}><span>Sweet Rascal · Yercaud</span><nav className={styles.nav} aria-label="Footer navigation">
      <Link href="/privacy">Privacy Policy</Link><a href="mailto:vishukaliappa@gmail.com">Contact support</a>
    </nav></footer>
  </div>;
}
