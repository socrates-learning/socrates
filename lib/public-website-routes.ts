// Shared website navigation. Only these exact informational destinations can be opened.
export const publicWebsiteNavigation = [
  { label: 'Home', href: '/website' },
  { label: 'How It Works', href: '/website/how-it-works' },
  { label: 'Features', href: '/website/features' },
  { label: 'Pricing', href: '/website/pricing' },
  { label: 'About', href: '/website/about' },
  { label: 'Contact', href: '/website/contact' },
] as const;

export const footerNavigation = [...publicWebsiteNavigation, { label: 'FAQ', href: '/website/faq' }] as const;
export const policyNavigation = [
  { label: 'Privacy', href: '/website/privacy' },
  { label: 'Terms', href: '/website/terms' },
  { label: 'Cookies', href: '/website/cookies' },
] as const;
export const websitePaths = [...footerNavigation, ...policyNavigation].map(page => page.href);
export type PublicWebsitePath = typeof websitePaths[number];

export function isPublicWebsitePath(pathname: string) {
  return websitePaths.some(path => path === pathname);
}
