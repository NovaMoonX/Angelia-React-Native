import { Link } from 'react-router-dom';
import { AngeliaLogo } from '@components/AngeliaLogo';

const EFFECTIVE_DATE = 'December 13, 2026';
const CONTACT_EMAIL = 'angelia-support@moondreams.dev';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className='space-y-3'>
      <h2 className='text-2xl font-semibold text-foreground'>{title}</h2>
      <div className='space-y-3 text-foreground/80 leading-relaxed'>{children}</div>
    </section>
  );
}

export default function PrivacyPolicy() {
  return (
    <div className='page flex flex-col items-center overflow-y-auto'>
      <div className='w-full max-w-3xl px-6 py-16 md:py-24 space-y-12'>
        {/* Header */}
        <header className='flex items-start justify-start'>
          <Link to='/' className='flex items-center gap-3 hover:opacity-80 transition-opacity'>
            <AngeliaLogo className='w-12 h-12 md:w-14 md:h-14' />
            <span className='text-2xl md:text-3xl font-bold text-foreground'>Angelia</span>
          </Link>
        </header>

        {/* Title */}
        <div className='space-y-3'>
          <h1 className='text-4xl md:text-5xl font-bold'>Privacy Policy</h1>
          <p className='text-foreground/60 text-sm'>Effective date: {EFFECTIVE_DATE}</p>
          <p className='text-foreground/80 leading-relaxed'>
            Angelia ("we", "us", or "our") is committed to protecting your privacy. This policy
            explains what information we collect, how we use it, and the choices you have.
          </p>
        </div>

        {/* Sections */}
        <Section title='1. Information We Collect'>
          <p>
            <strong>Account information.</strong> When you create an account we collect your name,
            email address, and profile photo (if provided).
          </p>
          <p>
            <strong>Content you create.</strong> Photos, videos, and text you post within your
            Circles are stored on our servers. You control who can see your content through Circle
            membership settings.
          </p>
          <p>
            <strong>GIF reactions.</strong> If you react with a GIF, we store which GIF you chose
            (KLIPY's ID and name for it, and its size) with the post or message, so the other people
            in the conversation can see it. We don't store the GIF's image or its web address; the
            app loads the picture from KLIPY each time. See "Third-Party Services" below for what the GIF picker
            sends to KLIPY.
          </p>
          <p>
            <strong>Device information.</strong> We may collect your device type, operating system
            version, and a push-notification token to send you in-app notifications.
          </p>
          <p>
            <strong>Usage data and crash reports.</strong> The app records how it is used and when
            it crashes, using Firebase Analytics and Firebase Crashlytics (Google). This includes
            which screens you open, and counts and kinds of what you do (for example that you
            posted a photo, joined a Circle, or reacted), how long an upload took, whether
            something failed, your app version, device model, operating system and country, and,
            when the app crashes, the technical details of the crash. It is linked to your account
            by your account ID only. It never includes your name, email, anything you write, your
            photos, videos or recordings, or other people's information. It is optional: turn off
            "Share usage and crash reports" in the app's Account settings and nothing more is
            sent. Angelia does not use an advertising ID and does not track you across other
            companies' apps or websites. When an account is deleted, its usage data is deleted
            from Google Analytics within about two months, and crash reports expire after 90 days.
            Our own systems follow the deletion time given under "Data Retention and Deletion"
            below.
          </p>
        </Section>

        <Section title='2. Camera and Microphone Access'>
          <p>
            Angelia requests access to your device's <strong>camera</strong> and{' '}
            <strong>microphone</strong> solely to let you capture photos and videos to share in your
            Circles. We do not record, transmit, or store any audio or video without your explicit
            action (e.g. tapping the record or capture button).
          </p>
          <p>
            Camera and microphone access is requested at the time you first attempt to use those
            features. You can revoke this permission at any time in your device's Settings without
            losing access to other parts of the app.
          </p>
        </Section>

        <Section title='3. Media Library Access'>
          <p>
            On Android 12 and earlier, Angelia requests read and write access to your device storage
            to let you select photos and videos from your gallery and to save media locally. On
            Android 13+, we request access only to photos and videos (not all files).
          </p>
          <p>We do not scan, read, or upload any file you have not explicitly selected.</p>
        </Section>

        <Section title='4. Notifications'>
          <p>
            Angelia uses push notifications (via Firebase Cloud Messaging, and Apple's Push
            Notification service on iPhone) to alert you when someone joins your Circle, sends a
            connection request, or shares new content with you. You can disable notifications at
            any time in your device's Settings.
          </p>
        </Section>

        <Section title='5. How We Use Your Information'>
          <ul className='list-disc list-inside space-y-1'>
            <li>To provide, maintain, and improve the Angelia app.</li>
            <li>To understand how the app is used and to find and fix crashes.</li>
            <li>To send you notifications about activity in your Circles.</li>
            <li>To authenticate your account and keep it secure.</li>
            <li>To respond to support requests.</li>
            <li>To comply with legal obligations.</li>
          </ul>
          <p>We do not sell your personal information to third parties.</p>
        </Section>

        <Section title='6. Third-Party Services'>
          <p>Angelia is built on Google Firebase, which provides:</p>
          <ul className='list-disc list-inside space-y-1'>
            <li>
              <strong>Firebase Authentication</strong> — secure sign-in.
            </li>
            <li>
              <strong>Cloud Firestore</strong> — structured data storage (posts, Circles, user
              profiles).
            </li>
            <li>
              <strong>Firebase Storage</strong> — media file hosting.
            </li>
            <li>
              <strong>Firebase Cloud Messaging</strong> — push notifications.
            </li>
            <li>
              <strong>Firebase Hosting</strong> — this website and Circle invite links.
            </li>
            <li>
              <strong>Firebase Analytics and Crashlytics</strong> — usage and crash reports,
              described under "Usage data and crash reports" above. You can turn them off in the
              app's Account settings. They do not use an advertising ID.
            </li>
          </ul>
          <p>
            Firebase's privacy practices are governed by Google's Privacy Policy:{' '}
            <a
              href='https://policies.google.com/privacy'
              target='_blank'
              rel='noopener noreferrer'
              className='text-primary underline underline-offset-2'
            >
              policies.google.com/privacy
            </a>
            .
          </p>
          <p>Angelia also uses these other services:</p>
          <ul className='list-disc list-inside space-y-1'>
            <li>
              <strong>Google Sign-In</strong> — if you choose to sign in with Google, Google shares
              your name, email address, and profile photo with us to create your account. Governed
              by Google's Privacy Policy (above).
            </li>
            <li>
              <strong>Apple Push Notification service</strong> — on iPhone, push notifications are
              delivered through Apple, using your device's push token.{' '}
              <a
                href='https://www.apple.com/legal/privacy/'
                target='_blank'
                rel='noopener noreferrer'
                className='text-primary underline underline-offset-2'
              >
                apple.com/legal/privacy
              </a>
              .
            </li>
            <li>
              <strong>Expo (app updates)</strong> — the app checks Expo's update service for new
              versions of its code. Expo receives your IP address and basic app and device
              information (such as the app version, platform, and update ID). We send no account
              information.{' '}
              <a
                href='https://expo.dev/privacy'
                target='_blank'
                rel='noopener noreferrer'
                className='text-primary underline underline-offset-2'
              >
                expo.dev/privacy
              </a>
              .
            </li>
            <li>
              <strong>KLIPY (GIF reactions)</strong> — only if you open the GIF tab of the reaction
              picker, search for a GIF, or pick one. The app then contacts KLIPY directly (not
              through our servers) and sends: any search words you type, a scrambled (hashed)
              identifier that is not your account ID or email, your device's region (for example
              "us"), and — because every internet request carries them — your IP address and device
              type. KLIPY uses this to find GIFs and to build your Recents list. GIF images load
              from KLIPY's servers, so KLIPY also sees your IP address when you view a GIF reaction
              in a Circle, even if you never opened the picker. If you never use GIFs or open
              them, nothing is sent to KLIPY. KLIPY's own policy allows it to use search words and
              IP addresses for statistics and to measure and improve advertising, and does not say
              how long it keeps them. Angelia has KLIPY's ads turned off and never sends KLIPY your
              name, email or account ID. You can ask KLIPY to delete what it holds through{' '}
              <a
                href='https://klipy.com/support/privacy-policy'
                target='_blank'
                rel='noopener noreferrer'
                className='text-primary underline underline-offset-2'
              >
                KLIPY's privacy policy
              </a>
              .
            </li>
          </ul>
        </Section>

        <Section title='7. Data Sharing'>
          <p>We share your information only in the following limited circumstances:</p>
          <ul className='list-disc list-inside space-y-1'>
            <li>
              <strong>With other users</strong> — content you post is visible to members of your
              Circles as you configure.
            </li>
            <li>
              <strong>With service providers</strong> — Firebase (Google) processes data on our
              behalf under a data processing agreement. Apple, Expo, and KLIPY receive only the
              limited information described in "Third-Party Services" above, to deliver
              notifications, app updates, and GIFs.
            </li>
            <li>
              <strong>Legal requirements</strong> — if required by law or to protect our legal
              rights.
            </li>
          </ul>
        </Section>

        <Section title='8. Data Retention and Deletion'>
          <p>
            We retain your account data for as long as your account is active. You can ask us to
            delete your account in the app: open Account, tap Delete account, and confirm. Within 14
            days of your request, your profile, posts, messages, reactions, connections and Circle
            memberships (and any Circles you host) are permanently removed from our systems. Until
            then the account keeps working and you can cancel the request in Account.
          </p>
          <p>
            If you can&apos;t use the app, or want specific content removed, contact us at{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className='text-primary underline underline-offset-2'>
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </Section>

        <Section title="9. Children's Privacy">
          <p>
            Angelia is not directed at children under 13. We do not knowingly collect personal
            information from children under 13. If you believe we have inadvertently collected such
            information, please contact us and we will delete it promptly.
          </p>
        </Section>

        <Section title='10. Changes to This Policy'>
          <p>
            We may update this policy from time to time. When we do, we will update the effective
            date at the top of this page and notify you through the app if the changes are
            significant.
          </p>
        </Section>

        <Section title='11. Contact Us'>
          <p>
            Questions or concerns about this privacy policy? Reach us at:
          </p>
          <p>
            <a href={`mailto:${CONTACT_EMAIL}`} className='text-primary underline underline-offset-2'>
              {CONTACT_EMAIL}
            </a>
          </p>
        </Section>

        {/* Footer nav */}
        <div className='pt-4 border-t border-foreground/10'>
          <Link to='/' className='text-sm text-foreground/60 hover:text-foreground transition-colors'>
            ← Back to Home
          </Link>
        </div>
      </div>
    </div>
  );
}
