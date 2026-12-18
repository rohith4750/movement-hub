"use client";

import dayjs, { type Dayjs } from "dayjs";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import InputAdornment from "@mui/material/InputAdornment";
import MenuItem from "@mui/material/MenuItem";
import Popover from "@mui/material/Popover";
import Radio from "@mui/material/Radio";
import Select, { type SelectChangeEvent } from "@mui/material/Select";
import Slider from "@mui/material/Slider";
import TextField from "@mui/material/TextField";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { TimePicker } from "@mui/x-date-pickers/TimePicker";
import { useState, type ReactNode } from "react";
import clsx from "clsx";

export interface SelectOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
}

/** Material UI dropdown — completely replaces native browser <select>. */
export function MuiSelect({
  value,
  onChange,
  options,
  placeholder,
  disabled,
  size = "small",
  className,
  fullWidth = true,
  displayEmpty = true,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  size?: "small" | "medium";
  className?: string;
  fullWidth?: boolean;
  displayEmpty?: boolean;
  error?: boolean;
}) {
  const handleChange = (e: SelectChangeEvent<string>) => {
    onChange(String(e.target.value));
  };

  return (
    <Select
      value={value}
      onChange={handleChange}
      disabled={disabled}
      size={size}
      fullWidth={fullWidth}
      displayEmpty={displayEmpty}
      error={error}
      className={className}
      sx={{
        minWidth: fullWidth ? 0 : 120,
        maxWidth: "100%",
        bgcolor: "#fff",
        borderRadius: "6px",
        fontSize: size === "small" ? "0.8125rem" : "0.875rem",
        "& .MuiSelect-select": {
          py: size === "small" ? "5px" : "6px",
          px: "9px",
        },
      }}
      renderValue={(selected) => {
        if (selected === "" && placeholder) {
          return <span className="text-slate-400">{placeholder}</span>;
        }
        const hit = options.find((o) => o.value === selected);
        return hit ? hit.label : selected;
      }}
    >
      {options.map((opt) => (
        <MenuItem key={opt.value} value={opt.value} disabled={opt.disabled}>
          {opt.label}
        </MenuItem>
      ))}
    </Select>
  );
}

/** Material UI X DatePicker using YYYY-MM-DD strings. Completely replaces <input type="date">. */
export function MuiDatePicker({
  value,
  onChange,
  min,
  max,
  disabled,
  clearable,
  placeholder = "Select date",
  className,
  size = "small",
  fullWidth = true,
}: {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  clearable?: boolean;
  placeholder?: string;
  className?: string;
  size?: "small" | "medium";
  fullWidth?: boolean;
}) {
  const parsed: Dayjs | null = value && /^\d{4}-\d{2}-\d{2}/.test(value) ? dayjs(value.slice(0, 10)) : null;

  return (
    <DatePicker
      value={parsed && parsed.isValid() ? parsed : null}
      onChange={(next) => {
        if (!next) {
          onChange("");
          return;
        }
        if (next.isValid()) onChange(next.format("YYYY-MM-DD"));
      }}
      format="DD/MM/YYYY"
      minDate={min ? dayjs(min) : undefined}
      maxDate={max ? dayjs(max) : undefined}
      disabled={disabled}
      slotProps={{
        textField: {
          size,
          fullWidth,
          className,
          "aria-label": placeholder,
          sx: {
            width: fullWidth ? "100%" : undefined,
            minWidth: 0,
            maxWidth: "100%",
            bgcolor: "#fff",
            borderRadius: "6px",
            "& .MuiPickersOutlinedInput-root, & .MuiOutlinedInput-root": {
              borderRadius: "6px",
              fontSize: size === "small" ? "0.8125rem" : "0.875rem",
              minWidth: 0,
              maxWidth: "100%",
              pr: 0.5,
            },
            "& .MuiPickersOutlinedInput-notchedOutline, & .MuiOutlinedInput-notchedOutline": {
              borderRadius: "6px",
              borderColor: "#d6e0ee",
            },
            "& .MuiPickersSectionList-root": {
              py: size === "small" ? "5px" : "6px",
              px: "2px",
              minWidth: 0,
            },
          },
        },
        field: clearable ? { clearable: true } : undefined,
        popper: {
          sx: {
            "& .MuiPaper-root": {
              borderRadius: "16px",
              border: "1px solid #e3e8f0",
              boxShadow: "0 16px 40px rgba(7, 26, 51, 0.16)",
            },
          },
        },
      }}
    />
  );
}

/** Material UI X TimePicker using HH:mm strings. Completely replaces <input type="time">. */
export function MuiTimePicker({
  value,
  onChange,
  disabled,
  className,
  size = "small",
  fullWidth = true,
  ampm = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  size?: "small" | "medium";
  fullWidth?: boolean;
  ampm?: boolean;
}) {
  const parsed: Dayjs | null =
    value && /^\d{2}:\d{2}/.test(value) ? dayjs(`2000-01-01T${value.slice(0, 5)}:00`) : null;

  return (
    <TimePicker
      value={parsed && parsed.isValid() ? parsed : null}
      onChange={(next) => {
        if (!next) {
          onChange("");
          return;
        }
        if (next.isValid()) onChange(next.format("HH:mm"));
      }}
      ampm={ampm}
      disabled={disabled}
      slotProps={{
        textField: {
          size,
          fullWidth,
          className,
          sx: {
            width: fullWidth ? "100%" : undefined,
            minWidth: 0,
            maxWidth: "100%",
            bgcolor: "#fff",
            borderRadius: "6px",
            "& .MuiPickersOutlinedInput-root, & .MuiOutlinedInput-root": {
              borderRadius: "6px",
              fontSize: size === "small" ? "0.8125rem" : "0.875rem",
              minWidth: 0,
              maxWidth: "100%",
              pr: 0.5,
            },
            "& .MuiPickersOutlinedInput-notchedOutline, & .MuiOutlinedInput-notchedOutline": {
              borderRadius: "6px",
              borderColor: "#d6e0ee",
            },
            "& .MuiPickersSectionList-root": {
              py: size === "small" ? "5px" : "6px",
              px: "2px",
              minWidth: 0,
            },
          },
        },
        popper: {
          sx: {
            "& .MuiPaper-root": {
              borderRadius: "16px",
              border: "1px solid #e3e8f0",
              boxShadow: "0 16px 40px rgba(7, 26, 51, 0.16)",
            },
          },
        },
      }}
    />
  );
}

/** Material UI Checkbox with optional inline label. */
export function MuiCheckbox({
  checked,
  onChange,
  label,
  disabled,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  const box = (
    <Checkbox
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
  if (!label) return <span className={className}>{box}</span>;
  return (
    <FormControlLabel
      className={className}
      disabled={disabled}
      control={box}
      label={<span className="text-sm font-medium text-navy-900">{label}</span>}
      sx={{ m: 0, alignItems: "center", gap: 0.25 }}
    />
  );
}

/** Material UI Radio button. */
export function MuiRadio({
  checked,
  onChange,
  disabled,
  className,
}: {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return <Radio checked={checked} onChange={onChange} disabled={disabled} className={className} sx={{ p: 0.5 }} />;
}

/** Material UI Slider replacing native <input type="range">. */
export function MuiSlider({
  value,
  onChange,
  min = 0,
  max = 10,
  step = 1,
  color = "secondary",
  disabled,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  color?: "primary" | "secondary";
  disabled?: boolean;
}) {
  return (
    <Box sx={{ px: 1 }}>
      <Slider
        value={value}
        min={min}
        max={max}
        step={step}
        marks
        valueLabelDisplay="auto"
        color={color}
        disabled={disabled}
        onChange={(_, v) => onChange(Array.isArray(v) ? v[0] : v)}
      />
    </Box>
  );
}

const SWATCHES = [
  "#173b69",
  "#245089",
  "#0284c7",
  "#059669",
  "#16a34a",
  "#c9a14a",
  "#d97706",
  "#ea580c",
  "#e11d48",
  "#9333ea",
  "#475569",
  "#0c2344",
];

/** Material UI Color Picker (swatch popover + hex field) — replaces native <input type="color">. */
export function MuiColorPicker({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (hex: string) => void;
  className?: string;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const safe = /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#173b69";

  return (
    <div className={className}>
      <TextField
        size="small"
        fullWidth
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="#173b69"
        onClick={(e) => setAnchor(e.currentTarget)}
        slotProps={{
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <button
                  type="button"
                  aria-label="Pick colour"
                  onClick={(e) => {
                    e.stopPropagation();
                    setAnchor(e.currentTarget);
                  }}
                  className="h-5 w-5 cursor-pointer rounded-md border border-slate-200 shadow-sm"
                  style={{ backgroundColor: safe }}
                />
              </InputAdornment>
            ),
          },
        }}
      />
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{ paper: { sx: { p: 1.5, borderRadius: 3, border: "1px solid #e3e8f0" } } }}
      >
        <div className="grid grid-cols-6 gap-2">
          {SWATCHES.map((hex) => (
            <button
              key={hex}
              type="button"
              onClick={() => {
                onChange(hex);
                setAnchor(null);
              }}
              className={clsx(
                "h-7 w-7 cursor-pointer rounded-lg border-2 transition hover:scale-110",
                safe.toLowerCase() === hex.toLowerCase() ? "border-navy-900 ring-2 ring-gold-300" : "border-white shadow-sm",
              )}
              style={{ backgroundColor: hex }}
              aria-label={hex}
            />
          ))}
        </div>
      </Popover>
    </div>
  );
}
