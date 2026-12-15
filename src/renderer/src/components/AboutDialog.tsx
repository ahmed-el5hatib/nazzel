import type { ToolState } from '../lib/app-types'
import { useI18n } from '../lib/i18n'
import { ExternalIcon } from './Icons'

interface Props {
  version: string
  tools: ToolState
  onClose: () => void
}

/**
 * The only external links in the app. Both open in the real browser through
 * the main process, which only accepts these two addresses.
 */
const LINKS = [
  { label: 'github.com/ahmed-el5hatib', url: 'https://github.com/ahmed-el5hatib' },
  { label: 'linkedin.com/in/el5hatib', url: 'https://www.linkedin.com/in/el5hatib' }
]

/**
 * The Android build, on the phone beside the desktop.
 *
 * One address, always the newest release, so neither the code nor the QR needs
 * touching when a new build ships. The image is the same QR as the README, and
 * the address is written out under it for anyone who would rather type it.
 */
const PHONE = '+201094929531'

const ANDROID_DOWNLOAD =
  'https://github.com/ahmed-el5hatib/nazzel-android/releases/latest/download/nazzel-android.apk'

export default function AboutDialog({ version, tools, onClose }: Props) {
  const { t } = useI18n()
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog narrow" onClick={(event) => event.stopPropagation()}>
        <header className="dialog-head">
          <h2>{t('عن نزّل', 'About Nazzel')}</h2>
          <button className="icon-btn" onClick={onClose} title={t('اقفل', 'Close')}>
            ✕
          </button>
        </header>
        <div className="dialog-body about">
          <div className="about-name">
            <img src="./assets/nazzel-icon-128.png" alt="" width={34} height={34} />
            <span>Nazzel</span>
            <span className="arabic" lang="ar">نزّل</span>
          </div>
          <p>
            {t(
              'برنامج تنزيل للكمبيوتر. أي نوع ملفات عبر HTTP، مقسوم على أكتر من اتصال ويكمّل من المكان اللي وقف عنده، وكمان يوتيوب وباقي مواقع الفيديو عن طريق yt-dlp.',
              'A desktop download manager. Any file type over HTTP, split across several connections with resume, plus YouTube and other video sites through yt-dlp.'
            )}
          </p>
          <dl>
            <div>
              <dt>{t('الإصدار', 'Version')}</dt>
              <dd>{version}</dd>
            </div>
            <div>
              <dt>{t('الرخصة', 'License')}</dt>
              <dd>MIT</dd>
            </div>
            <div>
              <dt>{t('محرك الفيديو', 'Video engine')}</dt>
              <dd>
                {tools.ytdlp.available
                  ? `yt-dlp ${tools.ytdlp.version ?? ''}`
                  : t('yt-dlp (مش مثبّت)', 'yt-dlp (not installed)')}
              </dd>
            </div>
            <div>
              <dt>{t('مبني بـ', 'Built with')}</dt>
              <dd>Electron, React, TypeScript</dd>
            </div>
            <div>
              <dt>{t('عامله', 'Built by')}</dt>
              <dd>
                Ahmed El-khatib <span className="arabic" lang="ar">أحمد الخطيب</span>
              </dd>
            </div>
            <div>
              <dt>{t('الهاتف', 'Phone')}</dt>
              <dd>
                <button
                  className="link-btn phone-link"
                  title={t('افتح لوحة الاتصال', 'Open the dialer')}
                  onClick={() => void window.nazzel.openUrl(`tel:${PHONE}`)}
                >
                  {PHONE}
                </button>
              </dd>
            </div>
          </dl>
          <div className="about-android">
            <div className="about-android-text">
              <strong>{t('نزّل على أندرويد', 'Nazzel on Android')}</strong>
              <p>
                {t(
                  'صوّر الكود بالموبايل، أو افتح الرابط — بينزّل آخر نسخة من التطبيق على طول.',
                  'Scan the code with your phone, or open the link — it always downloads the newest build.'
                )}
              </p>
              <button
                className="link-btn"
                title={t('افتح رابط أندرويد في المتصفح', 'Open the Android link in your browser')}
                onClick={() => void window.nazzel.openUrl(ANDROID_DOWNLOAD)}
              >
                <ExternalIcon />
                {t('نزّل نسخة أندرويد', 'Download the Android build')}
              </button>
              <code className="about-android-url">{ANDROID_DOWNLOAD}</code>
            </div>
            <img
              src="./assets/nazzel-android-qr.png"
              alt={t('كود QR لتحميل نسخة أندرويد', 'QR code for the Android build')}
              width={132}
              height={132}
            />
          </div>

          <div className="about-links">
            {LINKS.map((link) => (
              <button
                key={link.url}
                className="link-btn"
                title={t(`افتح ${link.url} في المتصفح`, `Open ${link.url} in your browser`)}
                onClick={() => void window.nazzel.openUrl(link.url)}
              >
                <ExternalIcon />
                {link.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
