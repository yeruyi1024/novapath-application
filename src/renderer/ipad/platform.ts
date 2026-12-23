export const IPAD_PLATFORM = 'ios';
export const supportsDesktopTools = () => typeof window === 'undefined' || window.electron?.platform !== IPAD_PLATFORM;
