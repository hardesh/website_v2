import { notFound } from 'next/navigation';
import site from '@site';
import { pageMeta } from '@/lib/seo';
import AsteroidField from '@/components/AsteroidField';

export function generateMetadata() {
  return pageMeta({
    title: 'Asteroid Field',
    description: 'A small game above the horizon: tap the asteroids before they drift away. Smaller ones are worth more.',
    path: '/asteroids',
  });
}

export default function Asteroids() {
  if (!site.game.enabled) notFound();
  return <AsteroidField sky={site.sky} game={site.game} />;
}
