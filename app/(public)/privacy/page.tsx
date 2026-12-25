import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '../public.module.css';

export const metadata: Metadata = {
  title: 'Privacy Policy | Sweet Rascal CRM',
  description: 'How Sweet Rascal CRM accesses, uses, stores and shares customer information and Google Contacts data.',
  alternates: { canonical: 'https://sweet-rascal-self.vercel.app/privacy' },
};

export default function PrivacyPolicy() {
  return <article className={styles.legal}>
    <h1>Privacy Policy</h1><p>Sweet Rascal CRM · Policy version 1</p>
    <p>This policy explains how Sweet Rascal CRM handles information for restaurant service and accommodation billing at Sweet Rascal and Regent Hill Side Villa and Resort, Yercaud. For questions or requests, contact <a href="mailto:vishukaliappa@gmail.com">vishukaliappa@gmail.com</a>.</p>
    <h2>Information used by the CRM</h2>
    <p>Authorised staff may record guest names, optional phone numbers, additional contacts, contact notes, private owner notes, addresses, visit or stay details, orders, invoices, payment records and refunds. Payment records identify the method and amount; the CRM does not need your Google password or UPI PIN.</p>
    <h2>Google account access</h2>
    <p>When the owner chooses to connect Google Contacts, Google asks for permission to access contacts and basic account identity. The app uses the account email to confirm that the configured restaurant account is connected. It receives authorisation tokens, not your Google password.</p>
    <p>The Google Contacts permission allows contact management. This CRM uses it to read, create and update contacts. It does not delete Google contacts as part of archiving a CRM customer.</p>
    <h2>Google Contacts data and its purpose</h2>
    <ul>
      <li>The app reads contact names, phone numbers, contact notes and label membership to preview a selected label, import eligible contacts and update linked customers.</li>
      <li>Importing a label limits which contacts are brought into the CRM by that import. Sync may still read the broader Google address book to identify duplicate numbers and existing matches.</li>
      <li>When saving customers to Google, the app sends names, the main number, selected additional numbers and the phone contact note. Private owner notes are kept in the CRM and are not included in Google contact updates.</li>
      <li>Manual sync and any configured scheduled sync use the saved authorisation. Updates can require review if the same contact has changed in both systems.</li>
    </ul>
    <h2>Visit summaries in Google Contacts</h2>
    <p>After a bill is issued for a linked customer, the CRM can add a short summary of dining, room-food or room-stay details to that customer's Google contact note. This can include visit dates, guest and stay details, dishes, charges, payments, corrections and refunds. Blacklist status, guest ratings and private owner notes are excluded. People with access to the connected Google account or its synced devices may see these summaries.</p>
    <p>Manual notes and the visit-date index are protected. When Google contact space is limited, older automatically generated detail blocks may be removed from the Google copy only; complete issued records remain in CRM. If protected text cannot fit, sync pauses rather than deleting it. Older invoices are not automatically backfilled.</p>
    <h2>Storage and access</h2>
    <p>Imported contact details and business records are stored in the CRM database. The app stores the Google refresh token encrypted on the server so it can sync without asking for consent on every request. Access to CRM information is controlled by staff accounts and permissions. Session cookies support sign-in and access control.</p>
    <p>The application is hosted on Vercel and uses MongoDB Atlas for persistent business data. These service providers process information as needed to host and operate the CRM. Information selected for Google sync is sent to Google. Authorised users may download reports or customer exports, which must be handled securely.</p>
    <h2>Limited use of Google data</h2>
    <p>Google user data is used to provide the customer-contact features described here. It is not sold, used for advertising or used to train general-purpose AI models. Access is limited to authorised business users and service providers needed to operate the application, or disclosures required by law.</p>
    <p>Sweet Rascal CRM’s use and transfer of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including its Limited Use requirements.</p>
    <h2>Retention, archiving and deletion</h2>
    <p>Customer details are retained while needed for guest relationships and business operations. Bills, payments and associated records may need to be retained for accounting, legal obligations or resolving disputes. Archiving hides a customer from the active list; it is not permanent deletion and does not remove the Google contact.</p>
    <p>To request access, correction or deletion of your information, email <a href="mailto:vishukaliappa@gmail.com">vishukaliappa@gmail.com</a> with enough detail to identify the record. We may ask you to verify your identity. A request to delete data will be assessed against applicable record-retention obligations; backup copies may remain until their retention cycle ends.</p>
    <h2>Disconnecting Google</h2>
    <p>The connected account owner can remove this app’s access using <a href="https://myaccount.google.com/connections">Google Account connections</a>. Revoking permission prevents future authorised Google access but does not automatically erase contact details already imported into the CRM. Contact support to request removal of stored integration credentials or imported data.</p>
    <h2>Optional voice typing</h2>
    <p>If staff use voice typing for a contact note, the browser requests microphone permission. Speech processing depends on the browser or device provider and may use its online services. The CRM saves the resulting text as a contact note; voice typing is optional.</p>
    <h2>Policy changes and support</h2>
    <p>We update this page when the app’s data practices change. For the current policy or any concerns, contact <a href="mailto:vishukaliappa@gmail.com">vishukaliappa@gmail.com</a>. You can also return to the <Link href="/home">public homepage</Link>.</p>
  </article>;
}
