import { Head, Html, Main, NextScript } from "next/document";

// Applies the saved theme before first paint so dark mode does not flash light on load.
const themeScript = `(function(){try{var t=localStorage.getItem("psa_theme");if(t==="dark"){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark";}}catch(e){}})();`;

export default function Document() {
  return (
    <Html lang="en">
      <Head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
