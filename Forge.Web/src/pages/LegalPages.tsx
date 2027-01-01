import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { CONTACT_EMAIL, EFFECTIVE_DATE, GOVERNING_STATE, OPERATOR } from '../legal'
import { TIME_OUT } from '../timeout'
import { Page } from '../components'

// The Privacy Policy, Terms of Use, and Support pages: their URLs go in App Store Connect. Keep them in step with what
// the app actually does, and bump EFFECTIVE_DATE (legal.ts) when the policy or terms change. Not legal advice: have a
// lawyer review them.

const link = 'text-coral-ink underline'
const BACK = { to: '/settings', label: 'Settings' }

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Page title={title} back={BACK}>
      <p className="-mt-3 text-[15px] text-muted">Effective {EFFECTIVE_DATE}</p>
      <article className="space-y-5 text-[17px] leading-relaxed">{children}</article>
      <nav aria-label="Legal" className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-4 text-[15px]">
        <Link to="/privacy" className={link}>
          Privacy Policy
        </Link>
        <Link to="/terms" className={link}>
          Terms of Use
        </Link>
        <Link to="/support" className={link}>
          Help &amp; Support
        </Link>
      </nav>
    </Page>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-[20px] font-bold">{title}</h2>
      <div className="space-y-2 text-ink/85">{children}</div>
    </section>
  )
}

/** A link to another site, which opens in a new tab and says so to screen readers. */
function External({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={link}>
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}

const Email = () => (
  <a href={`mailto:${CONTACT_EMAIL}`} className={link}>
    {CONTACT_EMAIL}
  </a>
)

export function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        Forge tracks your workouts, food, weight, and habits. It's operated by {OPERATOR} ("we", "us") and built to know
        nothing about you: everything you log stays on your iPhone (or, on the website, in your browser), there's no Forge account and no Forge server, there are
        no ads or analytics, and we never sell or share your personal information.
      </p>

      <Section title="What stays on your phone">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>What you log.</strong> Your workouts, maxes, routines, and weekly plan, the food you log and the meals
            you save, your weigh-ins, your habits and check-offs,{TIME_OUT && ' your Time Out plans,'} and your goals with what they're
            worked out from (sex, birth year, height, weight, activity level, and your goal and goal weight). Forge stores
            them only on your iPhone, which includes them in its iCloud backup if you have iCloud Backup turned on. We never
            receive them.
          </li>
          <li>
            <strong>Apple Health, if you connect it.</strong> In the iPhone app you can let Forge read your workouts (from
            your Apple Watch and other apps), heart rate, active calories, heart rate variability,
            sleep, steps, and weight from Apple Health. Forge uses and keeps them only on your phone, to show them with your
            training, count them in your calorie budget, and show your recovery and progress. Health data never leaves your
            phone, is never used for advertising or marketing, never sold, and never shared with anyone. Forge only reads
            from Health; it never writes to it. To stop it, use Settings → Apple Health → Stop Syncing on This iPhone in
            Forge, or the Health app (Sharing → Apps → Forge).
          </li>
          {TIME_OUT && (
            <li>
              <strong>Screen Time, if you use Time Out.</strong> In the iPhone app, Time Out blocks the apps you choose with
              Apple's Screen Time. Apple's picker gives Forge only codes for them, which Forge can't read: it never learns which
              apps you chose or how you use them. All it learns is how many you chose and whether a plan's daily limit was
              reached, and that's kept on your phone. To stop it, delete your plans in
              Forge, or turn off Forge's access in Settings → Screen Time.
            </li>
          )}
          <li>
            <strong>Your Claude API key.</strong> The AI features use your own Anthropic API key, which you add in
            Settings. It's kept in the iPhone's Keychain and sent only to Anthropic, with each AI request you make.
          </li>
          <li>
            <strong>Your settings</strong>, the workout in progress, and the backups you make. A backup is a file you save
            wherever you choose (for example Files or iCloud Drive); we never receive it.
          </li>
        </ul>
      </Section>

      <Section title="What leaves your phone">
        <p>Only what a feature needs, sent straight from your phone to the service that answers it, and only when you use it:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Food searches and barcodes</strong> go to the US Department of Agriculture's FoodData Central and to
            Open Food Facts. They receive the words you search for or the barcode you scan, not anything you've logged.
          </li>
          <li>
            <strong>Photos you scan</strong> (nutrition labels and meals), <strong>meals you describe</strong>, and{' '}
            <strong>AI searches</strong> go to Anthropic, whose Claude AI works out the nutrition and sends it back, using
            your API key. With Say a Meal, your iPhone (Apple's speech recognition) turns what you say into text first; only
            the text goes to Anthropic. Scan a Label and Say a Meal are worked out on your iPhone first, and go to Anthropic
            only when it isn't sure. You're asked before your first scan. AI use is billed to your Anthropic account.
          </li>
          <li>
            <strong>Messages you send us.</strong> If you email us, we receive what you send, and use it only to reply and
            improve Forge.
          </li>
        </ul>
        <p>
          Like any website, these services, and the host of the Forge website if you visit it, receive your IP address and
          basic request details in order to answer.
        </p>
      </Section>

      <Section title="What we don't do">
        <p>
          We don't sell your personal information or share it for advertising, don't show ads, don't use analytics or
          tracking of any kind, don't track you across other companies' apps or websites, and don't use data brokers.
        </p>
      </Section>

      <Section title="Services Forge uses">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Anthropic</strong> reads the photos you scan, the meals you describe, and your AI searches, only when
            you do. Under its commercial terms, Anthropic doesn't train its models on them, and it normally deletes them
            within 30 days. Forge keeps only the foods you log.{' '}
            <External href="https://www.anthropic.com/legal/privacy">Anthropic's privacy policy</External>
          </li>
          <li>
            <strong>USDA FoodData Central</strong> answers food searches.{' '}
            <External href="https://fdc.nal.usda.gov">fdc.nal.usda.gov</External>
          </li>
          <li>
            <strong>Open Food Facts</strong> answers food searches and barcodes.{' '}
            <External href="https://world.openfoodfacts.org/privacy">Open Food Facts' privacy policy</External>
          </li>
          <li>
            <strong>Apple</strong> provides iCloud Backup and Apple Health, under your own Apple account.{' '}
            <External href="https://www.apple.com/legal/privacy/">Apple's privacy policy</External>
          </li>
        </ul>
      </Section>

      <Section title="If you used Forge before December 2026">
        <p>
          Forge used to keep what you logged on our server, under your Sign in with Apple account. We'll delete the server
          and its copy when we shut it down; email <Email /> to have yours deleted sooner.
        </p>
      </Section>

      <Section title="How long it's kept, and your choices">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>On your phone:</strong> until you delete it. Settings → Erase All Data removes everything Forge keeps on
            this phone. Deleting the app does too, except your Claude API key, which can stay in the iPhone's Keychain:
            remove it first, with Settings → Claude API key → Remove Key. A backup you saved stays wherever you saved it
            until you delete it.
          </li>
          <li>
            <strong>Access, correction, and deletion:</strong> depending on where you live (for example California, other US
            states, the European Economic Area, or the UK), you may have rights over your personal information. Since what
            you log is only on your phone, you can see, correct, export (Settings → Export My Data), and delete it yourself
            at any time. For messages you've sent us, email <Email />; we'll answer within 30 days. We won't treat you
            differently for using these rights.
          </li>
          <li>
            If you're in the EEA or UK, you can also complain to your local data protection authority. Forge sends data to
            the services above only to provide the features you use, with your consent (photo scans).
          </li>
        </ul>
      </Section>

      <Section title="Security">
        <p>
          What you log is protected by your iPhone's own security: its passcode, Face ID or Touch ID, and the encryption iOS
          applies to app data. Everything Forge sends uses encryption (HTTPS). Keep your backup files somewhere only you
          can open, since anyone with one can read what's in it.
        </p>
      </Section>

      <Section title="Children">
        <p>
          Forge is for people 13 and older, and doesn't knowingly collect personal information from children under 13. If
          you believe a child has given us personal information, email <Email /> and we'll delete it.
        </p>
      </Section>

      <Section title="Changes and contact">
        <p>
          If this policy changes, we'll update this page and the date above, and ask you to agree again in the app if the
          change is significant. Questions or requests: <Email />.
        </p>
      </Section>
    </LegalPage>
  )
}

export function TermsPage() {
  return (
    <LegalPage title="Terms of Use">
      <p>
        These terms are an agreement between you and {OPERATOR} ("we", "us"), which operates Forge. By using the Forge
        website or app, you agree to them. If you don't agree, please don't use Forge.
      </p>

      <Section title="What Forge is">
        <p>
          Forge is a free app for logging workouts, food, weight, and habits, with goals and progress to keep you going.
          It's for general fitness and wellness information only.
        </p>
      </Section>

      <Section title="Not medical advice">
        <p>
          Forge isn't a medical device and doesn't give medical advice. Its calorie and macro goals, exercise calories, and
          nutrition from searches and photo scans are estimates, and can be wrong; photo scans in particular are read by
          AI and can mistake a food or a portion. Check anything that matters to you.
        </p>
        <p>
          Talk to a doctor before starting a new diet or exercise program, especially if you're pregnant, have a health
          condition, take medication, or have a history of disordered eating. Stop exercising and get help if you feel pain,
          dizziness, or shortness of breath. In an emergency, call 911.
        </p>
      </Section>

      <Section title="Using Forge">
        <p>You agree not to:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>break any law while using Forge;</li>
          <li>disrupt, overload, or try to gain unauthorized access to Forge or the services it uses;</li>
          <li>copy, resell, or redistribute Forge as your own service.</li>
        </ul>
        <p>
          What you log is yours, and it's kept only on your phone. You're responsible for what you enter and for keeping
          your phone and your backups secure, and you can delete it all at any time in Settings. We have no copy, so we
          can't recover it: if you lose your phone or delete Forge without a backup (Settings → Back Up All Data, or your
          iPhone's iCloud Backup), what you logged is gone.
        </p>
      </Section>

      <Section title="Other services">
        <p>
          Forge uses services from other companies: Anthropic reads photos you scan, meals you describe, and AI searches, and the USDA's
          FoodData Central and Open Food Facts answer food searches. If you got the app from Apple's App Store, Apple's{' '}
          <External href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/">Licensed Application End User License Agreement</External>{' '}
          also applies. We're not responsible for other companies' services or websites we link to. The AI features use your
          own Anthropic API key: Anthropic bills your Anthropic account for that use, under its own terms.
        </p>
      </Section>

      <Section title="Ownership">
        <p>
          Forge's name, logo, design, and software belong to {OPERATOR}. Forge's source code is published on GitHub for
          transparency; publishing it doesn't give anyone a license to reuse it.
        </p>
      </Section>

      <Section title="No warranty">
        <p>
          Forge is provided "as is" and "as available", without warranties of any kind, express or implied, including
          warranties of accuracy, reliability, availability, merchantability, fitness for a particular purpose, and
          non-infringement. We don't promise that Forge will be uninterrupted, error-free, or accurate.
        </p>
      </Section>

      <Section title="Limits on our liability">
        <p>
          To the fullest extent the law allows, {OPERATOR} won't be liable for any indirect, incidental, special,
          consequential, or punitive damages, or for injury, lost data, or other loss, arising from your use of Forge or
          your reliance on its information. Our total liability for any claim about Forge is limited to US$50. Some places
          don't allow these limits, so they may not all apply to you; nothing in these terms limits rights you have under
          laws that can't be waived.
        </p>
      </Section>

      <Section title="Changes">
        <p>
          We may change Forge, or stop offering it, at any time. We may update these terms; the date above shows when they
          last changed, and continuing to use Forge after a change means you accept it.
        </p>
      </Section>

      <Section title="Governing law">
        <p>
          These terms are governed by the laws of the Commonwealth of {GOVERNING_STATE} and applicable US federal law,
          without regard to conflict-of-law rules. Any dispute will be handled in the state or federal courts located in{' '}
          {GOVERNING_STATE}, unless the law where you live gives you the right to bring it elsewhere. If any part of these
          terms can't be enforced, the rest still applies.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          Questions about these terms: <Email />. How we handle your data is covered in the{' '}
          <Link to="/privacy" className={link}>
            Privacy Policy
          </Link>
          .
        </p>
      </Section>
    </LegalPage>
  )
}

const QUESTIONS: [string, ReactNode][] = [
  ['How do I back up my data?', "Settings → Back Up All Data saves everything you've logged as one file: choose Save to Files and put it in iCloud Drive, or anywhere you like. Your iPhone's own iCloud Backup includes Forge too."],
  ['How do I get my data on a new phone?', 'Restore the new phone from your iPhone backup, or install Forge and use Settings → Restore from Backup with a file you saved. Restoring replaces everything Forge has on that phone.'],
  ['How are my calorie goals worked out?', 'From your details in Settings → Goals, with the Mifflin-St Jeor formula most dietitians use, adjusted for your activity and goal. You can change any number by hand. On workout days, Forge adds an estimate of what you burned.'],
  ['How do I turn on the AI features?', 'Scan a Label, Snap a Meal, Say a Meal, and Search with AI use your own Claude API key. Create one at console.anthropic.com (Settings → API Keys), then paste it in Forge under Settings → Claude API key. Anthropic bills your account for what you use, so set a monthly spend limit there.'],
  ['A photo scan got it wrong.', 'Scans are read by your iPhone or by AI, and are estimates. Check the numbers before you log, and edit them if they look off. A clear, flat, well-lit photo of the label works best.'],
  ['How does Time Out block apps?', "In the iPhone app, each Time Out plan blocks the apps you choose with Apple's Screen Time until that day's goals are done, or once its daily limit is used. Forge asks for Screen Time access the first time you choose apps. Goals start over at midnight, so the apps lock again then. On the website the goals work, but blocking needs the iPhone app."],
  ['How do I delete my data?', "Settings → Erase All Data removes everything Forge keeps on this phone. Deleting the app does too, except your Claude API key, which can stay in the iPhone's Keychain: remove it first, with Settings → Claude API key → Remove Key. Save a backup first if you want to keep your data."],
]

export function SupportPage() {
  return (
    <LegalPage title="Help & Support">
      <Section title="Contact us">
        <p>
          Email <Email /> with questions, problems, or ideas. Tell us what you were doing and which screen you were on. We
          usually reply within a few days.
        </p>
      </Section>
      <Section title="Common questions">
        <dl className="space-y-3">
          {QUESTIONS.filter(([question]) => TIME_OUT || !question.includes('Time Out')).map(([question, answer]) => (
            <div key={question}>
              <dt className="font-semibold text-ink">{question}</dt>
              <dd>{answer}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section title="Credits">
        <p>
          Exercise animations from <External href="https://exercisedb.dev">ExerciseDB (exercisedb.dev)</External>.
        </p>
      </Section>
    </LegalPage>
  )
}
