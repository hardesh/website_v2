import site from '@site';
import SkyPhoto from './SkyPhoto';
import TopBar from './TopBar';
import styles from './SkyBand.module.css';

/** The top bar on a strip of the header photo's dark upper sky, fading into the page. For pages without a title band. */
export default function SkyBand() {
  return (
    <div className={styles.band}>
      <SkyPhoto image={site.headerImage} focusY={0} />
      <div className={styles.fade} aria-hidden="true" />
      <div className={styles.inner}>
        <TopBar name={site.name} nav={site.nav} />
      </div>
    </div>
  );
}
