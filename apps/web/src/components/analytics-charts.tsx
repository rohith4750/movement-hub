"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { LucideIcon } from "lucide-react";
import { Empty } from "./ui";

export const CHART_COLORS = [
  "#173b69", // navy-700
  "#c9a14a", // gold-500
  "#047857", // emerald-700
  "#245089", // navy-600
  "#e11d48", // rose-600
  "#d97706", // amber-600
  "#64748b", // slate-500
];

function CustomTooltip({
  active,
  payload,
  label,
  formatter,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string }[];
  label?: string;
  formatter?: (v: number) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-[6px] border border-[#e3e8f0] bg-white px-3 py-2 text-xs shadow-lg">
      {label && <div className="mb-1 font-bold text-navy-900">{label}</div>}
      <div className="space-y-0.5">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted">
              <span className="h-2 w-2 rounded-full" style={{ background: entry.color ?? "#173b69" }} />
              {entry.name}
            </span>
            <span className="font-bold text-navy-900">
              {formatter ? formatter(Number(entry.value ?? 0)) : entry.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Smooth gradient area chart for daily revenue / trend series. */
export function TrendAreaChart({
  data,
  xKey = "label",
  yKey = "value",
  name = "Value",
  color = "#c9a14a",
  height = 240,
  formatter,
}: {
  data: Record<string, string | number>[];
  xKey?: string;
  yKey?: string;
  name?: string;
  color?: string;
  height?: number;
  formatter?: (v: number) => string;
}) {
  if (!data.length) return <Empty>No data for this period.</Empty>;
  const gradId = `grad-${color.replace("#", "")}`;
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={color} stopOpacity={0.32} />
              <stop offset="95%" stopColor={color} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#edf0f5" vertical={false} />
          <XAxis
            dataKey={xKey}
            tick={{ fontSize: 10, fill: "#55657d" }}
            axisLine={{ stroke: "#e3e8f0" }}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 10, fill: "#55657d" }}
            axisLine={false}
            tickLine={false}
            width={52}
            tickFormatter={(v) => (formatter ? formatter(Number(v)) : String(v))}
          />
          <Tooltip content={<CustomTooltip formatter={formatter} />} />
          <Area
            type="monotone"
            dataKey={yKey}
            name={name}
            stroke={color}
            strokeWidth={2.5}
            fill={`url(#${gradId})`}
            activeDot={{ r: 5, fill: "#0c2344", stroke: color, strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Interactive donut chart with center total/label and crisp legend. */
export function DonutChart({
  data,
  centerValue,
  centerLabel,
  height = 220,
  formatter,
}: {
  data: { name: string; value: number; color?: string }[];
  centerValue?: string;
  centerLabel?: string;
  height?: number;
  formatter?: (v: number) => string;
}) {
  const nonZero = data.filter((d) => d.value > 0);
  if (!nonZero.length) return <Empty>No data for this period.</Empty>;
  const total = nonZero.reduce((s, d) => s + d.value, 0);

  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row">
      <div className="relative shrink-0" style={{ width: height, height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={nonZero}
              dataKey="value"
              nameKey="name"
              innerRadius="62%"
              outerRadius="88%"
              paddingAngle={2}
              strokeWidth={0}
            >
              {nonZero.map((d, i) => (
                <Cell key={d.name} fill={d.color ?? CHART_COLORS[i % CHART_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip content={<CustomTooltip formatter={formatter} />} />
          </PieChart>
        </ResponsiveContainer>
        {(centerValue || centerLabel) && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            {centerValue && <div className="text-lg font-bold text-navy-900 leading-tight">{centerValue}</div>}
            {centerLabel && <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">{centerLabel}</div>}
          </div>
        )}
      </div>

      <div className="w-full min-w-0 flex-1 space-y-1.5">
        {nonZero.map((d, i) => {
          const pct = total ? Math.round((d.value / total) * 100) : 0;
          return (
            <div key={d.name} className="flex items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-sm"
                  style={{ background: d.color ?? CHART_COLORS[i % CHART_COLORS.length] }}
                />
                <span className="truncate font-medium text-navy-900">{d.name}</span>
              </div>
              <div className="shrink-0 font-semibold text-navy-700">
                {formatter ? formatter(d.value) : d.value}
                <span className="ml-1.5 text-[10px] font-normal text-muted">({pct}%)</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Crisp vertical bar chart with optional highlighted bar. */
export function CategoryBarChart({
  data,
  height = 220,
  color = "#173b69",
  highlightLabel,
  highlightColor = "#c9a14a",
  formatter,
  barColors,
}: {
  data: { label: string; value: number; color?: string | null }[];
  height?: number;
  color?: string;
  highlightLabel?: string | null;
  highlightColor?: string;
  formatter?: (v: number) => string;
  barColors?: boolean;
}) {
  if (!data.length) return <Empty>No data for this period.</Empty>;
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#edf0f5" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 10, fill: "#55657d" }}
            axisLine={{ stroke: "#e3e8f0" }}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 10, fill: "#55657d" }}
            axisLine={false}
            tickLine={false}
            width={46}
            tickFormatter={(v) => (formatter ? formatter(Number(v)) : String(v))}
          />
          <Tooltip content={<CustomTooltip formatter={formatter} />} />
          <Bar dataKey="value" name="Total" radius={[5, 5, 0, 0]} maxBarSize={44}>
            {data.map((entry, idx) => (
              <Cell
                key={entry.label}
                fill={
                  entry.color
                    ? entry.color
                    : highlightLabel && entry.label === highlightLabel
                    ? highlightColor
                    : barColors
                    ? CHART_COLORS[idx % CHART_COLORS.length]
                    : color
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Grouped comparison bar chart (e.g. No-show vs Cancel rate per physiotherapist). */
export function ComparisonBarChart({
  data,
  series,
  height = 240,
  formatter,
}: {
  data: Record<string, string | number>[];
  series: { key: string; name: string; color: string }[];
  height?: number;
  formatter?: (v: number) => string;
}) {
  if (!data.length) return <Empty>No data for this period.</Empty>;
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#edf0f5" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 10, fill: "#55657d" }}
            axisLine={{ stroke: "#e3e8f0" }}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 10, fill: "#55657d" }}
            axisLine={false}
            tickLine={false}
            width={42}
            tickFormatter={(v) => (formatter ? formatter(Number(v)) : String(v))}
          />
          <Tooltip content={<CustomTooltip formatter={formatter} />} />
          {series.map((s) => (
            <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={28} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Smart insight callout pill. */
export function InsightCard({
  icon: Icon,
  title,
  value,
  tone = "navy",
}: {
  icon: LucideIcon;
  title: string;
  value: string;
  tone?: "navy" | "gold" | "success" | "warning" | "danger";
}) {
  const styles = {
    navy: "border-navy-100 bg-navy-50/70 text-navy-900",
    gold: "border-cream-border bg-cream text-navy-900",
    success: "border-emerald-200 bg-emerald-50 text-emerald-900",
    warning: "border-amber-200 bg-amber-50 text-amber-900",
    danger: "border-rose-200 bg-rose-50 text-rose-900",
  }[tone];
  const iconCls = {
    navy: "text-navy-700",
    gold: "text-gold-700",
    success: "text-emerald-700",
    warning: "text-amber-700",
    danger: "text-rose-700",
  }[tone];

  return (
    <div className={`flex items-center gap-2.5 rounded-[6px] border px-3 py-2 text-xs ${styles}`}>
      <Icon size={15} className={`shrink-0 ${iconCls}`} />
      <div className="min-w-0">
        <div className="text-[10px] font-bold uppercase tracking-wider opacity-70">{title}</div>
        <div className="truncate font-semibold">{value}</div>
      </div>
    </div>
  );
}
