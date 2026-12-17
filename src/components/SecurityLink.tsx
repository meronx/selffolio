import { openSecurityDetail } from '../stores/portfolioStore';
import styles from './SecurityLink.module.css';

export default function SecurityLink(props: { uuid: string; name: string }) {
  return (
    <button
      type="button"
      class={styles.link}
      onClick={(e) => {
        e.stopPropagation();
        openSecurityDetail(props.uuid);
      }}
    >
      {props.name}
    </button>
  );
}
