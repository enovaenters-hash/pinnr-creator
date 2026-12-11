// POVGo brand shapes: the Play Pin from the logo (48×48 box).
export const PIN_PATH = 'M24 47C24 47 5 29 5 18A19 19 0 0 1 43 18C43 29 24 47 24 47Z';
export const PLAY_PATH = 'M19.5 10.5L31.5 18L19.5 25.5Z';

export const ICE = '#2fa9e0';
export const SUN = '#ffd23f';
export const INK = '#13293a';

/** Play Pin marker as an SVG string (for Leaflet divIcons). */
export function pinSvg(size: number, fill = ICE, cut = '#ffffff', stroke = INK) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 48 48" style="display:block;overflow:visible;filter:drop-shadow(0 2px 3px rgba(19,41,58,.35))" aria-hidden="true">`
    + `<path d="${PIN_PATH}" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>`
    + `<path d="${PLAY_PATH}" fill="${cut}"/></svg>`;
}

/**
 * Where people can write to us about privacy or their data. Leave empty until there is a real
 * inbox; the Privacy and Terms pages only show a contact line once this is filled in.
 */
export const CONTACT_EMAIL = 'povgosocial+hello@gmail.com';

/** The address people should share. Links we copy or hand to the share sheet always use this, even when the page was opened on the old pinnr-creator.vercel.app address. */
export const SITE_URL = 'https://www.povgosocial.com';

/** Full shareable link for a path on this site, e.g. shareUrl('/c/andreco2689'). */
export const shareUrl = (path = '/') => SITE_URL + (path.startsWith('/') ? path : '/' + path);

/** The page you're on, but on the shareable address (keeps the path and ?query). */
export const shareCurrentUrl = () => SITE_URL + window.location.pathname + window.location.search;
