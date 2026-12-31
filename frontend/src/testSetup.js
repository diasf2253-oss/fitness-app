/** Before every test file: all languages loaded, as if already used once. */
import { LANGUAGES, loadLanguage } from './i18n'

await Promise.all(LANGUAGES.map(l => loadLanguage(l.code)))
