import { Show, type JSX, type ParentProps } from 'solid-js';
import styles from '../../../styles/chart.module.css';

export default function ChartCard(
  props: ParentProps<{
    title: string;
    controls?: JSX.Element;
    wide?: boolean;
  }>,
) {
  return (
    <section class={`${styles.chartCard} ${props.wide ? styles.wide : ''}`}>
      <header class={styles.chartHeader}>
        <h2>{props.title}</h2>
        <Show when={props.controls}>
          <div class={styles.chartControls}>{props.controls}</div>
        </Show>
      </header>
      <div class={styles.chartBody}>{props.children}</div>
    </section>
  );
}
