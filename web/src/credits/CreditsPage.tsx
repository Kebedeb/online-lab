import { credits } from 'virtual:credits'
import { PageTitle } from '../common/PageTitle'
import { SITE_NAME } from '../site'
import '../common/SimulationLayout.css'
import './CreditsPage.css'

/** The address of this page, relative so it works under any subpath. */
export const CREDITS_HREF = '#/credits'

/** What the site ships from others, with their licenses (web/plugins/licenses-plugin.ts). */
export default function CreditsPage() {
  const licenseHref = (file: string) => `${import.meta.env.BASE_URL}licenses/${file}`
  return (
    <div className="sim-page">
      <header className="sim-page__header">
        <a className="sim-page__back" href="#">
          ← Home
        </a>
        <div className="sim-page__heading">
          <PageTitle className="sim-page__title">Credits</PageTitle>
        </div>
      </header>
      <main className="credits">
        <p className="credits__intro">
          {SITE_NAME} is built with this software and these fonts. Each is sent to your browser with the site, under its own
          license.
        </p>
        <ul className="credits__list">
          {credits.map((c) => (
            <li key={c.id} className="credits__item">
              <h2 className="credits__name">
                {c.name} <span className="reading credits__version">{c.version}</span>
              </h2>
              <p className="credits__use">{c.use}</p>
              <p className="credits__links">
                <a href={licenseHref(c.file)}>{c.license}</a>
                <a href={c.source} rel="noreferrer">
                  Source code
                </a>
              </p>
            </li>
          ))}
        </ul>
      </main>
    </div>
  )
}
