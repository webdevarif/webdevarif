import type { Metadata } from "next";

import { LEGAL_CONTACT, LegalPage } from "../_components/legal-page";

export const metadata: Metadata = {
  title: "Privacy Policy · webdevarif",
  description:
    "What webdevarif collects on its website, in its CRM and through connected accounts such as Pinterest, how it is used and how to have it deleted.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro={
        <>
          <p>
            webdevarif (&ldquo;we&rdquo;, &ldquo;us&rdquo;) is operated by Arif Hossain, trading as WebDevArif, from Dhaka,
            Bangladesh. This policy covers the public website at webdevarif.com and the webdevarif CRM, a private work
            dashboard at webdevarif.com/dashboard that Arif uses to run his own projects and clients.
          </p>
          <p>
            If you are a visitor, sections 1 and 2 are the ones that matter. If you are a person whose social account is
            connected to the CRM, read section 3.
          </p>
        </>
      }
      sections={[
        {
          id: "visitors",
          title: "Visitors to webdevarif.com",
          body: (
            <>
              <p>
                We measure visits with a cookie-free counter. For each page view we record the page address, the referring
                address, campaign tags in the link (UTM), the type of device and browser, and an anonymous visitor code. The
                code is a one-way hash of your IP address and browser details mixed with a secret that changes every day, so
                it cannot be turned back into your IP address, and the same person looks like a new visitor the next day.
                Your raw IP address is not stored.
              </p>
              <p>
                The contact form on the home page does not send anything to our servers. It opens your own email program with a
                message addressed to {LEGAL_CONTACT}. We only receive it if you press send there.
              </p>
            </>
          ),
        },
        {
          id: "crm",
          title: "The webdevarif CRM",
          body: (
            <>
              <p>
                The CRM is a sign-in-only tool. It holds what its owner puts into it: workspaces, tasks, calendar entries,
                notes, client and invoice records, uploaded images and logos, and activity history. It is not open to the
                public and nothing in it is published unless the owner schedules a post.
              </p>
              <p>Sign-in goes through AuthPass, an external sign-in service. We receive your name and email address from it to recognise your account. We never see or store your password.</p>
            </>
          ),
        },
        {
          id: "connected",
          title: "Connected accounts (Pinterest, Facebook, LinkedIn, YouTube)",
          body: (
            <>
              <p>
                The CRM can connect to social accounts so the owner can schedule and publish posts from a calendar. A
                connection happens only when the account holder signs in on the platform&apos;s own page and approves access
                (OAuth), or pastes an access token they created themselves. We never ask for or store your platform password.
              </p>
              <p>What we receive and why:</p>
              <ul>
                <li>
                  <strong>Pinterest:</strong> the account name, the list of your boards (so you can choose where to pin), and
                  the Pins we create at your request. Permissions requested: read boards, create Pins, read account basics.
                </li>
                <li>
                  <strong>Facebook, LinkedIn, YouTube:</strong> the Page, company or channel name and the posts or videos we
                  publish at your request.
                </li>
              </ul>
              <p>
                Access tokens are encrypted before they are saved and are decrypted only on the server at the moment a scheduled
                post is sent. They are never shown in the browser. We use this data only to publish what you scheduled and to
                show you its status. We do not sell it, share it for advertising, use it to profile people, or use it to train
                machine learning models.
              </p>
              <p>
                You can disconnect at any time from the workspace, which deletes the stored token. You can also revoke access
                in the platform itself (for Pinterest: Settings, then Apps).
              </p>
            </>
          ),
        },
        {
          id: "tracker",
          title: "Website analytics for sites we run",
          body: (
            <>
              <p>
                The CRM includes an analytics tracker that the owner installs on websites he operates or builds for clients.
                It records page views, referrers, device type and the same daily-rotating anonymous visitor code described
                above, with no cookies. Session recordings are off unless switched on for a site, and then only for a sample
                of visits and for a few minutes each. Data is used to show that site&apos;s owner how it performs.
              </p>
            </>
          ),
        },
        {
          id: "sharing",
          title: "Who we share data with",
          body: (
            <>
              <p>We do not sell personal data. It is processed by the services that run the product:</p>
              <ul>
                <li>a hosting server and database that hold the application and its records;</li>
                <li>Cloudflare R2, which stores uploaded images and files privately;</li>
                <li>the social platforms you connect, which receive the posts you schedule;</li>
                <li>an email provider, when an invoice or notification is sent at the owner&apos;s request.</li>
              </ul>
              <p>We may disclose data if the law requires it.</p>
            </>
          ),
        },
        {
          id: "retention",
          title: "How long we keep it",
          body: (
            <p>
              Analytics visits are kept while the site they belong to is tracked and are deleted with it. CRM records are kept
              until the owner deletes them. A disconnected account&apos;s token is deleted immediately. Backups are overwritten
              on a rolling basis.
            </p>
          ),
        },
        {
          id: "rights",
          title: "Your rights and deletion",
          body: (
            <p>
              You can ask to see, correct or delete data we hold about you, including anything received from a connected
              Pinterest, Facebook, LinkedIn or YouTube account. Email {LEGAL_CONTACT} and we will act within 30 days. If you
              are in the EU, UK or a similar region you may also complain to your local data protection authority.
            </p>
          ),
        },
        {
          id: "security",
          title: "Security",
          body: (
            <p>
              Traffic uses HTTPS, tokens and secrets are encrypted at rest, access keys can be revoked, and files are served
              only to signed-in users. No system is perfectly secure, so we cannot promise absolute protection.
            </p>
          ),
        },
        {
          id: "changes",
          title: "Changes and contact",
          body: (
            <p>
              We will update the date at the top when this policy changes. Questions: {LEGAL_CONTACT}. Operator: Arif Hossain,
              WebDevArif, Dhaka, Bangladesh. Website: https://webdevarif.com.
            </p>
          ),
        },
      ]}
    />
  );
}
