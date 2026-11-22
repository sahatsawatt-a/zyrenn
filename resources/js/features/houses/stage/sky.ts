// The sun where it stands at the house's place at the hour asked, its
// shadows reaching over the whole house, and the sky to go with it: blue by
// day, warm at dawn and dusk, dark at night.
import { Color, Sphere, Vector3 } from 'three';
import type { Box3, DirectionalLight, HemisphereLight, Scene } from 'three';
import { sunDirection, sunPosition } from '../sun';
import type { HouseStageProps } from './types';

const smooth = (from: number, to: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - from) / (to - from)));

    return t * t * (3 - 2 * t);
};

/** The day asked for, or today. */
const dateOf = (props: Pick<HouseStageProps, 'date'>) => {
    const given = props.date ? new Date(props.date) : new Date();

    return Number.isNaN(given.getTime()) ? new Date() : given;
};

/** The sun where it is at the hour, its shadows over the whole house, and the sky to go with it. */
export function placeSun(
    {
        scene,
        sun,
        sky,
    }: { scene: Scene; sun: DirectionalLight; sky: HemisphereLight },
    bounds: Box3 | undefined,
    props: Pick<HouseStageProps, 'settings' | 'date' | 'time'>,
): void {
    const site = props.settings?.site ?? { lat: 13.7563, lng: 100.5018 };
    const position = sunPosition(site.lat, site.lng, dateOf(props), props.time);
    const way = sunDirection(position, props.settings?.north ?? 0);
    const day = smooth(-4, 12, position.elevation);
    const high = smooth(5, 40, position.elevation);
    const middle =
        bounds && !bounds.isEmpty()
            ? bounds.getCenter(new Vector3())
            : new Vector3();
    const radius =
        bounds && !bounds.isEmpty()
            ? bounds.getBoundingSphere(new Sphere()).radius + 1
            : 10;

    sun.position.set(
        middle.x + way.x * radius * 2,
        middle.y + Math.max(way.y, 0.02) * radius * 2,
        middle.z + way.z * radius * 2,
    );
    sun.target.position.copy(middle);
    sun.target.updateMatrixWorld();
    const shadow = sun.shadow.camera;
    shadow.left = -radius;
    shadow.right = radius;
    shadow.top = radius;
    shadow.bottom = -radius;
    shadow.near = 0.1;
    shadow.far = radius * 4;
    shadow.updateProjectionMatrix();
    sun.intensity = 3.2 * day * (0.5 + 0.5 * high);
    sun.color.set('#ffb36b').lerp(new Color('#fff6e8'), high);
    sky.intensity = 0.15 + 0.85 * day;
    scene.environmentIntensity = 0.08 + 0.27 * day;

    const air = new Color('#1d2438')
        .lerp(new Color('#f1b88c'), smooth(-6, 2, position.elevation))
        .lerp(new Color('#a9c9ea'), high);
    scene.background = air;
}
