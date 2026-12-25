import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '../public.module.css';

export const metadata: Metadata = {
  title: 'Sweet Rascal CRM | Restaurant & Room Billing',
  description: 'Learn about Sweet Rascal CRM: dining orders, room food and accommodation billing, customer records and optional Google Contacts sync.',
  alternates: { canonical: 'https://sweet-rascal-self.vercel.app/home' },
};

export default function PublicHome() {
  return <>
    <section className={styles.hero} aria-labelledby="home-title">
      <div><p className={styles.intro}>Sweet Rascal CRM · Yercaud</p>
        <h1 id="home-title">A thoughtful stay. A well-run service.</h1>
        <p>The staff workspace for Sweet Rascal restaurant and Regent Hill Side Villa and Resort. Manage dining orders, customer details and room billing in one place.</p>
        <div className={styles.actions}><Link href="/overview" prefetch={false} className={styles.primary}>Open staff workspace</Link><Link href="/privacy">How we use your data</Link></div>
      </div>
      <aside className={styles.ledger} aria-label="CRM features"><h2>From arrival to checkout</h2><dl>
        <div><dt>Dining & room food</dt><dd>Take orders, organise meal sessions and issue food bills.</dd></div>
        <div><dt>Room bookings</dt><dd>Manage room stays, advances, extra charges and accommodation invoices.</dd></div>
        <div><dt>Customers & reporting</dt><dd>Keep guest details and review payments, sales and GST reports.</dd></div>
      </dl></aside>
    </section>
    <section className={styles.section}><h2>Google Contacts, connected by choice</h2>
      <p>The owner can connect the restaurant’s Google account to import contacts from a selected label and keep linked customer details up to date. CRM customer names, phone numbers and phone contact notes can also be saved to Google Contacts.</p>
      <p>Google Contacts access is optional. The integration may read the wider address book to detect duplicate numbers before creating or updating contacts. Private owner notes are not sent to Google Contacts.</p>
      <p>Only authorised staff can open the CRM. Visitors do not need to connect a Google account to read this page or our <Link href="/privacy">Privacy Policy</Link>.</p>
    </section>
    <section className={`${styles.section} ${styles.columns}`}>
      <div><h2>Your connection stays in your control</h2><p>The Google account owner can revoke access through their Google Account. Imported CRM records remain until separately removed or handled through a data request.</p></div>
      <div><h2>Questions about your information?</h2><p>For support, privacy questions or a request to correct or delete information, email <a href="mailto:vishukaliappa@gmail.com">vishukaliappa@gmail.com</a>.</p></div>
    </section>
  </>;
}
