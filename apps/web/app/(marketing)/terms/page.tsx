import type { Metadata } from "next";

import { LEGAL_CONTACT, LegalPage } from "../_components/legal-page";

export const metadata: Metadata = {
  title: "Terms of Service · webdevarif",
  description: "The terms for using webdevarif.com, its free tools and the webdevarif CRM.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      intro={
        <p>
          These terms apply to webdevarif.com, its free tools and the webdevarif CRM, operated by Arif Hossain, trading as
          WebDevArif, Dhaka, Bangladesh. By using them you agree to these terms. See also the{" "}
          <a href="/privacy" className="text-primary hover:underline">
            Privacy Policy
          </a>
          .
        </p>
      }
      sections={[
        {
          id: "service",
          title: "What the service is",
          body: (
            <p>
              The website presents WebDevArif&apos;s Shopify and web development work and a set of free tools. The CRM is a
              private dashboard for managing workspaces, calendars, posts, clients and invoices. Access to the CRM is by
              invitation or by the owner&apos;s account only.
            </p>
          ),
        },
        {
          id: "use",
          title: "Acceptable use",
          body: (
            <>
              <p>You agree not to:</p>
              <ul>
                <li>break the law or another platform&apos;s rules through the service;</li>
                <li>try to access accounts, data or systems you are not allowed to;</li>
                <li>send spam or use the service to publish misleading or harmful content;</li>
                <li>overload or probe the service, or copy it in bulk by automated means.</li>
              </ul>
            </>
          ),
        },
        {
          id: "accounts",
          title: "Accounts and connected platforms",
          body: (
            <p>
              You are responsible for what is published through accounts you connect and for keeping your credentials and
              access keys safe. Connected platforms (Pinterest, Facebook, LinkedIn, YouTube and others) have their own terms,
              and you must follow them. You can disconnect an account or revoke access at any time. We may suspend a
              connection that breaks a platform&apos;s rules.
            </p>
          ),
        },
        {
          id: "content",
          title: "Your content",
          body: (
            <p>
              You keep ownership of what you upload or schedule. You allow us to store and transmit it only as needed to run
              the service, for example to send a scheduled post. You confirm you have the right to publish it.
            </p>
          ),
        },
        {
          id: "ip",
          title: "Our materials",
          body: (
            <p>
              The site design, code, text and logos belong to WebDevArif unless stated otherwise. Platform names and logos
              belong to their owners and are used only to identify those services.
            </p>
          ),
        },
        {
          id: "warranty",
          title: "No warranty",
          body: (
            <p>
              The service is provided &ldquo;as is&rdquo;. Free tools give estimates and may be wrong. A platform can reject or
              delay a post for reasons outside our control.
            </p>
          ),
        },
        {
          id: "liability",
          title: "Limit of liability",
          body: (
            <p>
              To the extent the law allows, WebDevArif is not liable for indirect or consequential loss, lost profit or lost
              data arising from use of the service, and total liability is limited to the amount you paid for it, which for
              free tools is nothing.
            </p>
          ),
        },
        {
          id: "law",
          title: "Changes, law and contact",
          body: (
            <p>
              We may update these terms and will change the date above when we do. Continued use means you accept the update.
              These terms are governed by the laws of Bangladesh. Contact: {LEGAL_CONTACT}.
            </p>
          ),
        },
      ]}
    />
  );
}
