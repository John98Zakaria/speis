import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBarcodeScanner } from "../scanner/useBarcodeScanner";

export const Route = createFileRoute("/scanner-test")({
  component: ScannerTest,
});

function ScannerTest() {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const [code, setCode] = useState<string | null>(null);
  const { cameraFailed } = useBarcodeScanner(video, code === null, setCode);

  return (
    <>
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">{t("scanner.title")}</h1>
        <Link to="/" className="text-green-800 underline">
          {t("scanner.back")}
        </Link>
      </header>
      <video
        ref={video}
        muted
        playsInline
        className="aspect-[3/4] w-full rounded-lg bg-black object-cover"
      />
      {cameraFailed && (
        <p className="rounded-lg bg-red-100 p-3 text-red-800">{t("scanner.cameraError")}</p>
      )}
      {code === null ? (
        <p className="text-stone-600">{t("scanner.hint")}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <p>
            {t("scanner.result")}:{" "}
            <output className="font-mono text-lg font-semibold">{code}</output>
          </p>
          <button
            type="button"
            onClick={() => setCode(null)}
            className="rounded-lg bg-green-800 px-4 py-3 font-medium text-white"
          >
            {t("scanner.again")}
          </button>
        </div>
      )}
    </>
  );
}
