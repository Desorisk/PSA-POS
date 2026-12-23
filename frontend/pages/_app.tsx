import type { AppProps } from "next/app";
import "../app/globals.css";
import { ToastProvider } from "../components/ui";
import { PreferencesProvider } from "../lib/preferences";
import { PosProvider } from "../components/PosDrawer";

export default function App({ Component, pageProps }: AppProps) {
  return (
    <PreferencesProvider>
      <ToastProvider><PosProvider><Component {...pageProps} /></PosProvider></ToastProvider>
    </PreferencesProvider>
  );
}
