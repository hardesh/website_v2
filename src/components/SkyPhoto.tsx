import type { CSSProperties } from 'react';
import Image from 'next/image';
import site from '@site';
import HorizonSky from './HorizonSky';
import { HORIZON_ASPECT, HORIZON_SRC } from '@/lib/horizon';
import styles from './SkyPhoto.module.css';

interface Props {
  image: string;
  /** Which part of the photo stays in view vertically when it is cropped: 0 = top, 1 = bottom (like object-position). */
  focusY: number;
  className?: string;
}

/**
 * A header photo that fills its positioned parent like `object-fit: cover`, with a dark scrim. Over the horizon photo
 * it also adds the moving sky. The sky has to sit on the whole uncropped photo, so instead of object-fit the photo
 * gets a box of its own aspect ratio, sized and placed with container units to crop exactly as cover would.
 */
export default function SkyPhoto({ image, focusY, className = '' }: Props) {
  const sky = site.sky.enabled && image === HORIZON_SRC;
  if (!sky) {
    return (
      <div className={`${styles.frame} ${className}`} aria-hidden="true">
        <Image className={styles.cover} src={image} alt="" fill priority sizes="100vw" style={{ objectPosition: `50% ${focusY * 100}%` }} />
        <div className={styles.scrim} />
      </div>
    );
  }
  return (
    <div className={`${styles.frame} ${styles.measured} ${className}`} aria-hidden="true">
      <div className={styles.photo} style={{ '--aspect': HORIZON_ASPECT, '--focus-y': focusY } as CSSProperties}>
        <Image src={image} alt="" fill priority sizes="(max-width: 900px) 900px, 100vw" />
        <div className={styles.scrim} />
        <HorizonSky settings={site.sky} />
      </div>
    </div>
  );
}
