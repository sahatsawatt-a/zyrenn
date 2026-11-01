// The screens a check is built on, as building one by clicking offers them.

import { Monitor, Smartphone, Tablet } from '@lucide/vue';

export const SCREENS = [
    {
        value: 'desktop' as const,
        label: 'Desktop',
        icon: Monitor,
        test: 'build-desktop',
    },
    {
        value: 'tablet' as const,
        label: 'Tablet',
        icon: Tablet,
        test: 'build-tablet',
    },
    {
        value: 'phone' as const,
        label: 'Phone',
        icon: Smartphone,
        test: 'build-phone',
    },
];
// On the page's own bar, only their pictures
export const SCREEN_ICONS = SCREENS.map(({ value, icon, label, test }) => ({
    value,
    icon,
    title: label,
    test: `${test}-now`,
}));
