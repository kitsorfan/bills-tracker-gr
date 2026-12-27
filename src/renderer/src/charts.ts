import type { EChartsOption } from './components/EChart';
import { compact } from './format';
import type { ChartTheme } from './theme';
import { tr } from '../../core/i18n';

/**
 * Option builders that apply the mark specs once:
 * bars ≤ 24px with 4px rounded data-ends, a 2px surface gap between stacked
 * segments, 2px lines, ≥ 8px markers with a 2px surface ring, hairline solid
 * gridlines, a legend for two or more series, one y-axis, crosshair tooltips.
 */

export interface SeriesSpec {
  name: string;
  data: Array<number | null>;
  color: string;
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function baseAxes(t: ChartTheme, categories: string[], format: (v: number) => string) {
  return {
    xAxis: {
      type: 'category',
      data: categories,
      axisLine: { lineStyle: { color: t.axis } },
      axisTick: { show: false },
      axisLabel: { color: t.text2, fontSize: 11, hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: t.grid, width: 1, type: 'solid' } },
      axisLabel: { color: t.text2, fontSize: 11, formatter: (v: number) => format(v) },
    },
  };
}

function legend(t: ChartTheme, n: number) {
  return n >= 2
    ? {
        legend: {
          top: 0,
          left: 0,
          icon: 'roundRect',
          itemWidth: 12,
          itemHeight: 8,
          itemGap: 14,
          textStyle: { color: t.text2, fontSize: 12 },
        },
      }
    : {};
}

function tooltipBox(t: ChartTheme) {
  return {
    backgroundColor: t.surface,
    borderColor: t.border,
    borderWidth: 1,
    padding: [8, 10],
    textStyle: { color: t.text, fontSize: 12 },
    extraCssText: 'box-shadow: 0 6px 20px rgba(0,0,0,0.15); border-radius: 8px;',
  };
}

function row(color: string, name: string, value: string, bold = false): string {
  return `<div style="display:flex;align-items:center;gap:8px;justify-content:space-between;min-width:160px">
    <span><span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${color};margin-right:6px"></span>${esc(name)}</span>
    <span style="font-variant-numeric:tabular-nums;${bold ? 'font-weight:600' : ''}">${esc(value)}</span></div>`;
}

export function columns(
  t: ChartTheme,
  opts: {
    categories: string[];
    series: SeriesSpec[];
    format: (v: number) => string;
    stacked?: boolean;
    /** 0–1 per category; partial months are drawn faded and say so in the tooltip. */
    coverage?: number[];
    showTotal?: boolean;
    axisFormat?: (v: number) => string;
  },
): EChartsOption {
  const { categories, series, format, stacked, coverage } = opts;
  const n = series.length;
  return {
    animationDuration: 300,
    // a legend of five or more entries can wrap to a second row
    grid: { left: 4, right: 12, top: n >= 5 ? 58 : n >= 2 ? 34 : 12, bottom: 4, containLabel: true },
    ...legend(t, n),
    ...baseAxes(t, categories, opts.axisFormat ?? compact),
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: t.mode === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)' } },
      ...tooltipBox(t),
      formatter: (params: Array<{ seriesName: string; value: number | null; color: string; dataIndex: number }>) => {
        if (!params.length) return '';
        const i = params[0].dataIndex;
        let html = `<div style="font-weight:600;margin-bottom:4px">${esc(categories[i])}</div>`;
        for (const p of [...params].reverse()) if (p.value !== null && p.value !== 0) html += row(series.find((s) => s.name === p.seriesName)?.color ?? p.color, p.seriesName, format(p.value));
        if (stacked && opts.showTotal !== false) {
          const total = params.reduce((a, p) => a + (p.value ?? 0), 0);
          html += `<div style="border-top:1px solid ${t.grid};margin-top:4px;padding-top:4px">${row('transparent', tr('Σύνολο'), format(total), true)}</div>`;
        }
        const c = coverage?.[i];
        if (c !== undefined && c < 0.95)
          html += `<div style="color:${t.text2};margin-top:4px">${c === 0 ? tr('Δεν υπάρχουν ακόμη λογαριασμοί') : tr('Μερικά στοιχεία ({0}% του μήνα)', Math.round(c * 100))}</div>`;
        return html;
      },
    },
    series: series.map((s, si) => ({
      name: s.name,
      type: 'bar',
      stack: stacked ? 'total' : undefined,
      barMaxWidth: 24,
      barGap: '12%',
      emphasis: { disabled: true },
      itemStyle: {
        color: s.color,
        // Only the outer end of a column is rounded; stacked segments are separated by a surface gap.
        borderRadius: !stacked || si === n - 1 ? [4, 4, 0, 0] : 0,
        borderColor: stacked ? t.surface : undefined,
        borderWidth: stacked ? 1 : 0,
      },
      data: s.data.map((v, i) => ({
        value: v,
        itemStyle: coverage && coverage[i] < 0.95 ? { opacity: 0.4 } : undefined,
      })),
    })),
  };
}

export function lines(
  t: ChartTheme,
  opts: {
    categories: string[];
    series: SeriesSpec[];
    format: (v: number) => string;
    axisFormat?: (v: number) => string;
    /** Name the lines at their ends (≤ 4 series, well apart). */
    endLabels?: boolean;
    refLine?: { value: number; label: string };
    yMin?: number | 'dataMin';
    area?: boolean;
    connectNulls?: boolean;
    showSymbols?: boolean;
  },
): EChartsOption {
  const { categories, series, format } = opts;
  const n = series.length;
  const showSymbol = opts.showSymbols ?? categories.length <= 40;
  return {
    animationDuration: 300,
    grid: { left: 4, right: opts.endLabels ? 56 : 16, top: n >= 2 && !opts.endLabels ? 34 : 14, bottom: 4, containLabel: true },
    ...(opts.endLabels ? {} : legend(t, n)),
    ...baseAxes(t, categories, opts.axisFormat ?? compact),
    yAxis: {
      ...baseAxes(t, categories, opts.axisFormat ?? compact).yAxis,
      min: opts.yMin === 'dataMin' ? undefined : opts.yMin,
      scale: opts.yMin === 'dataMin',
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: t.axis, width: 1 } },
      ...tooltipBox(t),
      formatter: (params: Array<{ seriesName: string; value: number | null; dataIndex: number }>) => {
        if (!params.length) return '';
        let html = `<div style="font-weight:600;margin-bottom:4px">${esc(categories[params[0].dataIndex])}</div>`;
        for (const p of params) {
          if (p.value === null || p.value === undefined) continue;
          html += row(series.find((s) => s.name === p.seriesName)?.color ?? t.text2, p.seriesName, format(p.value));
        }
        return html;
      },
    },
    series: series.map((s, si) => ({
      name: s.name,
      type: 'line',
      data: s.data,
      connectNulls: opts.connectNulls ?? false,
      showSymbol,
      symbol: 'circle',
      symbolSize: 8,
      lineStyle: { width: 2, color: s.color, cap: 'round', join: 'round' },
      itemStyle: { color: s.color, borderColor: t.surface, borderWidth: 2 },
      emphasis: { scale: 1.25, focus: 'none' },
      areaStyle: opts.area ? { color: s.color, opacity: 0.1 } : undefined,
      endLabel: opts.endLabels ? { show: true, formatter: '{a}', color: t.text2, fontSize: 12, distance: 6 } : undefined,
      markLine:
        si === 0 && opts.refLine
          ? {
              silent: true,
              symbol: 'none',
              lineStyle: { color: t.text2, width: 1.5, type: [6, 4] },
              label: { formatter: opts.refLine.label, color: t.text2, position: 'insideEndTop', fontSize: 11 },
              data: [{ yAxis: opts.refLine.value }],
            }
          : undefined,
    })),
  };
}

/** Horizontal bars for comparing a few named things (e.g. €/kWh per supplier). */
export function hbars(t: ChartTheme, opts: { labels: string[]; values: number[]; color: string; format: (v: number) => string }): EChartsOption {
  return {
    animationDuration: 300,
    grid: { left: 4, right: 70, top: 6, bottom: 4, containLabel: true },
    xAxis: { type: 'value', show: false },
    yAxis: {
      type: 'category',
      data: opts.labels,
      inverse: true,
      axisLine: { lineStyle: { color: t.axis } },
      axisTick: { show: false },
      axisLabel: { color: t.text, fontSize: 12 },
    },
    tooltip: {
      trigger: 'item',
      ...tooltipBox(t),
      formatter: (p: { name: string; value: number }) => row(opts.color, p.name, opts.format(p.value)),
    },
    series: [
      {
        type: 'bar',
        barMaxWidth: 18,
        data: opts.values,
        itemStyle: { color: opts.color, borderRadius: [0, 4, 4, 0] },
        label: { show: true, position: 'right', color: t.text, fontSize: 12, formatter: (p: { value: number }) => opts.format(p.value) },
      },
    ],
  };
}
