import { createTheme } from "@mui/material/styles";

export const muiTheme = createTheme({
  palette: {
    mode: "light",
    primary: {
      main: "#173b69",
      dark: "#0c2344",
      light: "#245089",
      contrastText: "#ffffff",
    },
    secondary: {
      main: "#c9a14a",
      dark: "#94702a",
      light: "#e5c67f",
      contrastText: "#071a33",
    },
    success: {
      main: "#047857",
      light: "#ecfdf5",
    },
    warning: {
      main: "#b45309",
      light: "#fffbeb",
    },
    error: {
      main: "#e11d48",
      light: "#fff1f2",
    },
    background: {
      default: "#f5f7fb",
      paper: "#ffffff",
    },
    text: {
      primary: "#0c2344",
      secondary: "#55657d",
    },
    divider: "#e3e8f0",
  },
  shape: {
    borderRadius: 6,
  },
  typography: {
    fontFamily: 'var(--font-inter), "Inter", ui-sans-serif, system-ui, -apple-system, sans-serif',
    fontSize: 13,
    h1: { fontWeight: 700, letterSpacing: "-0.025em" },
    h2: { fontWeight: 700, letterSpacing: "-0.02em" },
    h3: { fontWeight: 600, letterSpacing: "-0.015em" },
    h4: { fontWeight: 600, letterSpacing: "-0.015em" },
    body1: { fontSize: "0.84375rem", lineHeight: 1.45, letterSpacing: "-0.011em" },
    body2: { fontSize: "0.78125rem", lineHeight: 1.4, letterSpacing: "-0.008em" },
    button: {
      textTransform: "none",
      fontWeight: 600,
      letterSpacing: "-0.008em",
    },
  },
  components: {
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 6,
          backgroundColor: "#ffffff",
          fontSize: "0.875rem",
          "& .MuiOutlinedInput-notchedOutline": {
            borderColor: "#d6e0ee",
          },
          "&:hover .MuiOutlinedInput-notchedOutline": {
            borderColor: "#3f6ca8",
          },
          "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
            borderColor: "#c9a14a",
            borderWidth: 1.5,
          },
          "&.Mui-focused": {
            boxShadow: "0 0 0 3px #f7efdc",
          },
          "&.Mui-disabled": {
            backgroundColor: "#f8fafc",
          },
        },
        input: {
          padding: "6px 10px",
        },
        sizeSmall: {
          fontSize: "0.8125rem",
          "& .MuiOutlinedInput-input": {
            padding: "5px 9px",
          },
        },
      },
    },
    MuiSelect: {
      styleOverrides: {
        select: {
          display: "flex",
          alignItems: "center",
          minHeight: "unset",
        },
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: {
          borderRadius: 14,
          border: "1px solid #e3e8f0",
          boxShadow: "0 12px 32px rgba(7, 26, 51, 0.14)",
          marginTop: 4,
        },
        list: {
          padding: 6,
        },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          borderRadius: 6,
          fontSize: "0.8125rem",
          padding: "6px 10px",
          marginBottom: 1,
          minHeight: "unset",
          "&:last-of-type": { marginBottom: 0 },
          "&.Mui-selected": {
            backgroundColor: "#eef2f8",
            color: "#0c2344",
            fontWeight: 600,
          },
          "&.Mui-selected:hover": {
            backgroundColor: "#d6e0ee",
          },
          "&:hover": {
            backgroundColor: "#f5f7fb",
          },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        rounded: {
          borderRadius: 16,
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          borderRadius: 20,
          border: "1px solid #e3e8f0",
          boxShadow: "0 24px 60px rgba(7, 26, 51, 0.24)",
        },
      },
    },
    MuiCheckbox: {
      defaultProps: {
        size: "small",
      },
      styleOverrides: {
        root: {
          color: "#94a3b8",
          padding: 6,
          "&.Mui-checked": {
            color: "#173b69",
          },
        },
      },
    },
    MuiRadio: {
      defaultProps: {
        size: "small",
      },
      styleOverrides: {
        root: {
          color: "#94a3b8",
          "&.Mui-checked": {
            color: "#c9a14a",
          },
        },
      },
    },
    MuiSlider: {
      styleOverrides: {
        root: {
          color: "#c9a14a",
          height: 6,
        },
        rail: {
          backgroundColor: "#d6e0ee",
          opacity: 1,
        },
        thumb: {
          height: 18,
          width: 18,
          backgroundColor: "#173b69",
          border: "2px solid #ffffff",
          boxShadow: "0 2px 8px rgba(12, 35, 68, 0.25)",
          "&:hover, &.Mui-focusVisible": {
            boxShadow: "0 0 0 6px rgba(201, 161, 74, 0.25)",
          },
        },
        valueLabel: {
          backgroundColor: "#0c2344",
          borderRadius: 8,
          fontSize: 11,
          fontWeight: 700,
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: 6,
          fontWeight: 600,
          boxShadow: "none",
          "&:hover": {
            boxShadow: "none",
          },
        },
      },
    },
  },
});
