declare const __WEB_RESOURCE__: boolean | undefined
declare const __DESKTOP__: boolean | undefined

export const isWebResource = typeof __WEB_RESOURCE__ !== 'undefined' && __WEB_RESOURCE__

/** True only in the Electron app, where main-process features such as Local AI exist. */
export const isDesktop = typeof __DESKTOP__ !== 'undefined' && __DESKTOP__
