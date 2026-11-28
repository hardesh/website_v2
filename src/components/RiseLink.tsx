'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { MouseEvent, ReactNode } from 'react';
import { LIMB_TOP_OF_WIDTH, moveTo, RISE_LIMB_AT, RISE_MS, riseWidth, smallViewportHeight } from '@/lib/horizon';

interface Props {
  href: string;
  className?: string;
  children: ReactNode;
}

/**
 * The link from Home to Asteroid Field. It plays "the rise": the horizon photo slides down to where Asteroid Field
 * shows it, the sky darkens into space and the page content sinks away. Then Asteroid Field loads already in that
 * position, so the two pages read as one movement. Needs an ancestor with `data-home` that contains `data-horizon`.
 */
export default function RiseLink({ href, className, children }: Props) {
  const router = useRouter();

  const warm = () => {
    router.prefetch(href);
    import('@/lib/asteroids/pool').then((m) => m.warmAsteroids()).catch(() => {});
  };

  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const home = e.currentTarget.closest<HTMLElement>('[data-home]');
    const hz = home?.querySelector<HTMLElement>('[data-horizon]');
    warm();
    if (!home || !hz || home.dataset.rising != null || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    e.preventDefault();
    const vw = window.innerWidth;
    const vh = smallViewportHeight();
    const w = riseWidth(vw, vh);
    hz.style.transform = moveTo(hz.getBoundingClientRect(), w, RISE_LIMB_AT * vh - LIMB_TOP_OF_WIDTH * w, vw / 2);
    home.dataset.rising = '';
    document.documentElement.dataset.rise = 'up';
    window.setTimeout(() => router.push(href), RISE_MS);
  };

  return (
    <Link href={href} className={className} onClick={onClick} onPointerEnter={warm} onFocus={warm}>
      {children}
    </Link>
  );
}
