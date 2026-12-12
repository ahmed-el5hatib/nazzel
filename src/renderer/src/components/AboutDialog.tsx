import type { ToolState } from '../lib/app-types'

interface Props {
  version: string
  tools: ToolState
  onClose: () => void
}

export default function AboutDialog({ version, tools, onClose }: Props) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog narrow" onClick={(event) => event.stopPropagation()}>
        <header className="dialog-head">
          <h2>About Nazzel</h2>
          <button className="icon-btn" onClick={onClose} title="Close">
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
            A desktop download manager. Any file type over HTTP, split across several connections with
            resume, plus YouTube and other video sites through yt-dlp.
          </p>
          <dl>
            <div>
              <dt>Version</dt>
              <dd>{version}</dd>
            </div>
            <div>
              <dt>License</dt>
              <dd>MIT</dd>
            </div>
            <div>
              <dt>Video engine</dt>
              <dd>{tools.ytdlp.available ? `yt-dlp ${tools.ytdlp.version ?? ''}` : 'yt-dlp (not installed)'}</dd>
            </div>
            <div>
              <dt>Built with</dt>
              <dd>Electron, React, TypeScript</dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  )
}
