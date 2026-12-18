"use client";

import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v15-appRouter";
import { ThemeProvider } from "@mui/material/styles";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Slide, { type SlideProps } from "@mui/material/Slide";
import Snackbar from "@mui/material/Snackbar";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { muiTheme } from "@/lib/mui-theme";

type ToastSeverity = "success" | "info" | "warning" | "error";

interface FeedbackContextValue {
  notify: (message: string, severity?: ToastSeverity) => void;
  confirm: (message: string, title?: string) => Promise<boolean>;
}

const FeedbackContext = createContext<FeedbackContextValue>({
  notify: () => {},
  confirm: async () => false,
});

export function useFeedback() {
  return useContext(FeedbackContext);
}

function SlideUp(props: SlideProps) {
  return <Slide {...props} direction="up" />;
}

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: {
      successMessage?: string;
      silent?: boolean;
      silentError?: boolean;
    };
  }
}

export function Providers({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{
    key: number;
    open: boolean;
    message: string;
    severity: ToastSeverity;
  }>({
    key: 0,
    open: false,
    message: "",
    severity: "info",
  });

  const notify = useCallback((message: string, severity: ToastSeverity = "success") => {
    setToast({ key: Date.now(), open: true, message, severity });
  }, []);

  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
        },
        mutationCache: new MutationCache({
          onSuccess: (_data, _variables, _context, mutation) => {
            if (mutation.meta?.silent) return;
            if (mutation.meta?.successMessage) {
              notifyRef.current(mutation.meta.successMessage, "success");
            }
          },
          onError: (err, _variables, _context, mutation) => {
            if (mutation.meta?.silent || mutation.meta?.silentError) return;
            const msg = err instanceof Error ? err.message : "Something went wrong. Please try again.";
            notifyRef.current(msg, "error");
          },
        }),
      }),
  );

  const [dialog, setDialog] = useState<{
    open: boolean;
    title: string;
    message: string;
    resolve?: (ok: boolean) => void;
  }>({ open: false, title: "Confirm", message: "" });

  const confirm = useCallback((message: string, title = "Confirm action") => {
    return new Promise<boolean>((resolve) => {
      setDialog({ open: true, title, message, resolve });
    });
  }, []);

  const closeDialog = (result: boolean) => {
    setDialog((prev) => {
      prev.resolve?.(result);
      return { ...prev, open: false, resolve: undefined };
    });
  };

  return (
    <AppRouterCacheProvider options={{ enableCssLayer: true }}>
      <ThemeProvider theme={muiTheme}>
        <LocalizationProvider dateAdapter={AdapterDayjs}>
          <FeedbackContext.Provider value={{ notify, confirm }}>
            <QueryClientProvider client={client}>
              {children}
              <Snackbar
                key={toast.key}
                open={toast.open}
                autoHideDuration={toast.severity === "error" ? 5000 : 3200}
                onClose={(_, reason) => {
                  if (reason === "clickaway") return;
                  setToast((t) => ({ ...t, open: false }));
                }}
                slots={{ transition: SlideUp }}
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
              >
                <Alert
                  severity={toast.severity}
                  variant="filled"
                  onClose={() => setToast((t) => ({ ...t, open: false }))}
                  sx={{
                    borderRadius: "6px",
                    fontWeight: 600,
                    fontSize: "0.8125rem",
                    maxWidth: 420,
                    boxShadow: "0 10px 28px rgba(7, 26, 51, 0.22)",
                    py: 0.75,
                    alignItems: "center",
                  }}
                >
                  {toast.message}
                </Alert>
              </Snackbar>
              <Dialog
                open={dialog.open}
                onClose={() => closeDialog(false)}
                maxWidth="xs"
                fullWidth
              >
                <DialogTitle sx={{ fontWeight: 700, color: "#0c2344", pb: 1, fontSize: "1rem" }}>
                  {dialog.title}
                </DialogTitle>
                <DialogContent sx={{ fontSize: "0.8125rem", color: "#334155", whiteSpace: "pre-line" }}>
                  {dialog.message}
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2, gap: 1 }}>
                  <Button variant="outlined" size="small" color="primary" onClick={() => closeDialog(false)}>
                    Cancel
                  </Button>
                  <Button variant="contained" size="small" color="primary" onClick={() => closeDialog(true)}>
                    Confirm
                  </Button>
                </DialogActions>
              </Dialog>
            </QueryClientProvider>
          </FeedbackContext.Provider>
        </LocalizationProvider>
      </ThemeProvider>
    </AppRouterCacheProvider>
  );
}
