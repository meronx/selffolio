import { createMemo, createSignal, For, Show } from 'solid-js';
import styles from '../../../styles/chart.module.css';
import { createWidth, niceMax } from './createWidth';

export interface Bar {
  key: string;
  label: string;
  value: number;
  display: string;
}

const HEIGHT = 240;
const PAD = { top: 20, right: 6, bottom: 28, left: 6 };

export default function BarChart(props: {
  bars: Bar[];
  ariaLabel: string;
  color?: string;
}) {
  const { width, ref } = createWidth();
  const [hovered, setHovered] = createSignal<number | null>(null);

  const plotWidth = () => Math.max(width() - PAD.left - PAD.right, 10);
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const max = createMemo(() => {
    let peak = 0;
    for (const bar of props.bars) {
      if (bar.value > peak) peak = bar.value;
    }
    return niceMax(peak);
  });
  const band = () => plotWidth() / Math.max(props.bars.length, 1);
  const barWidth = () => Math.min(Math.max(band() * 0.56, 4), 40);
  const y = (value: number) => PAD.top + plotHeight - (value / max()) * plotHeight;
  const centerX = (index: number) => PAD.left + band() * index + band() / 2;

  const tooltipLeft = () => {
    const index = hovered();
    if (index === null) return 0;
    return Math.min(Math.max(centerX(index), 56), width() - 56);
  };

  return (
    <div class={styles.plot} ref={ref}>
      <svg
        width={width()}
        height={HEIGHT}
        role="group"
        aria-label={props.ariaLabel}
        onMouseLeave={() => setHovered(null)}
      >
        <line
          x1={PAD.left}
          x2={width() - PAD.right}
          y1={y(max() * 0.5)}
          y2={y(max() * 0.5)}
          class={styles.gridLine}
        />
        <line
          x1={PAD.left}
          x2={width() - PAD.right}
          y1={y(0)}
          y2={y(0)}
          stroke="var(--chart-grid)"
          stroke-width="1"
        />
        <For each={props.bars}>
          {(bar, index) => (
            <g
              role="img"
              tabindex="0"
              aria-label={`${bar.label}: ${bar.display}`}
              onMouseEnter={() => setHovered(index())}
              onFocus={() => setHovered(index())}
              onBlur={() => setHovered(null)}
            >
              <rect
                x={PAD.left + band() * index()}
                y={PAD.top}
                width={band()}
                height={plotHeight}
                fill="transparent"
              />
              <rect
                x={centerX(index()) - barWidth() / 2}
                y={y(bar.value)}
                width={barWidth()}
                height={Math.max(PAD.top + plotHeight - y(bar.value), bar.value > 0 ? 2 : 0)}
                rx="3"
                fill={props.color ?? 'var(--accent-vivid)'}
                opacity={hovered() === null || hovered() === index() ? 0.92 : 0.38}
              />
              {(() => {
                const total = props.bars.length;
                const skip = total > 16 ? 4 : total > 10 ? 2 : 1;
                const show = index() === 0 || index() === total - 1 || index() % skip === 0;
                return show ? (
                  <text
                    x={centerX(index())}
                    y={HEIGHT - 8}
                    class={styles.axisText}
                    text-anchor="middle"
                  >
                    {bar.label}
                  </text>
                ) : null;
              })()}
            </g>
          )}
        </For>
      </svg>
      <Show when={hovered() !== null}>
        <div
          class={styles.tooltip}
          style={{
            left: `${tooltipLeft()}px`,
            top: `${Math.max(y(props.bars[hovered()!]?.value ?? 0) - 8, 0)}px`,
          }}
        >
          <span class={styles.tooltipTitle}>{props.bars[hovered()!]?.label}</span>
          <span>{props.bars[hovered()!]?.display}</span>
        </div>
      </Show>
    </div>
  );
}
